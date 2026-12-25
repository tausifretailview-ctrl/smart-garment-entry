export type BackupFetchFilter =
  | { column: string; value: string }
  | { column: string; inValues: string[] };

export type BackupRow = Record<string, unknown>;

const ROW_CAP = 500_000;
const IN_CHUNK_SIZE = 200;

type PageResult = Promise<{ data: BackupRow[] | null; error: { message: string } | null }>;

// deno-lint-ignore no-explicit-any
type AnyClient = { from: (table: string) => any };

/**
 * Walk every row of `table` matching `filter`, one page at a time, handing each page to
 * `onPage`. Nothing is kept between pages, so a caller that writes pages straight to a file
 * holds only one page in memory (the nightly backup ran out of memory for big shops when it
 * gathered every table first).
 */
export async function forEachBackupPage(
  supabase: AnyClient,
  table: string,
  filter: BackupFetchFilter,
  onPage: (page: BackupRow[]) => Promise<void> | void,
  pageSize = 1000,
): Promise<{ count: number; error: string | null }> {
  let count = 0;

  const paginate = async (buildQuery: (offset: number) => PageResult): Promise<string | null> => {
    let offset = 0;
    while (true) {
      if (count >= ROW_CAP) return `${table}: row cap exceeded at offset ${offset}`;
      const { data, error } = await buildQuery(offset);
      if (error) return `${table}: ${error.message} at offset ${offset}`;
      const page = data || [];
      if (page.length) {
        count += page.length;
        await onPage(page);
      }
      if (page.length < pageSize) return null;
      offset += pageSize;
    }
  };

  if ("value" in filter) {
    const error = await paginate((offset) =>
      supabase.from(table)
        .select("*")
        .eq(filter.column, filter.value)
        .order("id", { ascending: true })
        .range(offset, offset + pageSize - 1)
    );
    return { count, error };
  }

  for (let i = 0; i < filter.inValues.length; i += IN_CHUNK_SIZE) {
    const chunk = filter.inValues.slice(i, i + IN_CHUNK_SIZE);
    const error = await paginate((offset) =>
      supabase.from(table)
        .select("*")
        .in(filter.column, chunk)
        .order("id", { ascending: true })
        .range(offset, offset + pageSize - 1)
    );
    if (error) return { count, error };
  }
  return { count, error: null };
}

/** Collect every matching row (paged, so the 1000-row API limit never cuts a table short). */
export async function fetchAllRows(
  supabase: AnyClient,
  table: string,
  filter: BackupFetchFilter,
  pageSize = 1000,
): Promise<{ rows: BackupRow[]; error: string | null }> {
  const rows: BackupRow[] = [];
  const { error } = await forEachBackupPage(supabase, table, filter, (page) => {
    rows.push(...page);
  }, pageSize);
  if (error) return { rows: [], error };
  return { rows, error: null };
}

/**
 * Builds a gzip-compressed file from text pieces as they are written, so the whole
 * uncompressed backup never sits in memory as one string. Backup JSON shrinks about 8-10x.
 */
export class GzipTextWriter {
  private writer: WritableStreamDefaultWriter<BufferSource>;
  private output: Promise<ArrayBuffer>;
  private encoder = new TextEncoder();
  /** Uncompressed bytes written so far. */
  rawBytes = 0;

  constructor() {
    const stream = new CompressionStream("gzip");
    this.writer = stream.writable.getWriter();
    this.output = new Response(stream.readable).arrayBuffer();
  }

  async write(text: string): Promise<void> {
    if (!text) return;
    const bytes = this.encoder.encode(text);
    this.rawBytes += bytes.length;
    await this.writer.write(bytes);
  }

  async finish(): Promise<Uint8Array> {
    await this.writer.close();
    return new Uint8Array(await this.output);
  }
}

/**
 * Streams `{"data":{"table":[rows...],...},"metadata":{...}}` into a gzip file, table by table.
 * Same shape as the old pretty-printed backup JSON (key order aside), so a restore reads both.
 */
export class GzipBackupJsonWriter {
  private gz = new GzipTextWriter();
  private tableCount = 0;
  private rowsInTable = 0;

  async begin(): Promise<void> {
    await this.gz.write('{"data":{');
  }

  async startTable(table: string): Promise<void> {
    await this.gz.write(`${this.tableCount ? "," : ""}${JSON.stringify(table)}:[`);
    this.tableCount += 1;
    this.rowsInTable = 0;
  }

  async writeRows(rows: BackupRow[]): Promise<void> {
    if (!rows.length) return;
    const json = JSON.stringify(rows);
    await this.gz.write(`${this.rowsInTable ? "," : ""}${json.slice(1, -1)}`);
    this.rowsInTable += rows.length;
  }

  async endTable(): Promise<void> {
    await this.gz.write("]");
  }

  async finish(metadata: Record<string, unknown>): Promise<{ bytes: Uint8Array; rawBytes: number }> {
    await this.gz.write(`},"metadata":${JSON.stringify(metadata)}}`);
    const bytes = await this.gz.finish();
    return { bytes, rawBytes: this.gz.rawBytes };
  }
}
