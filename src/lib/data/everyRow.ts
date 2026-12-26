import { SERVER_MAX_ROWS } from "@/lib/data/fetchInIdBatches";

type Pageable = {
  order: (column: string) => Pageable;
  range: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>;
};

/**
 * Await a built read past the server's 1,000-row limit, in the usual `{ data, error }` shape:
 *
 *   const { data, error } = await everyRow(query.order("sale_date"));
 *
 * For lists that nearly always fit one request (one customer's bills), where the query is already
 * put together with optional filters. The table needs an `id`: it is added as the last sort key so
 * pages neither overlap nor skip rows. An error on any page gives no rows at all, never a part.
 */
export async function everyRow<T, E = Error>(
  query: PromiseLike<{ data: T[] | null; error: E | null }>,
): Promise<{ data: T[] | null; error: E | null }> {
  const read = (query as unknown as Pageable).order("id");
  const rows: T[] = [];
  for (let from = 0; ; from += SERVER_MAX_ROWS) {
    const { data, error } = await read.range(from, from + SERVER_MAX_ROWS - 1);
    if (error) return { data: null, error: error as E };
    rows.push(...((data ?? []) as T[]));
    if ((data?.length ?? 0) < SERVER_MAX_ROWS) return { data: rows, error: null };
  }
}
