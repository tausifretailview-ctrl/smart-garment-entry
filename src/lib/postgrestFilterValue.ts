/**
 * Typed text placed inside a PostgREST filter string, as in `.or(\`name.ilike.${pgFilterValue(\`%${term}%\`)}\`)`.
 *
 * `.or()` takes one raw string where `,` separates conditions and `( )` group them, so a search
 * typed as `red, blue` or `(new)` used to break the search or add a condition the screen never
 * meant. PostgREST reads a double-quoted value as one plain value (the Supabase client quotes
 * `.in()` values the same way), so the typed text is wrapped in quotes. A `"` in the text is
 * dropped, and so is a trailing backslash, which could otherwise swallow the closing quote.
 *
 * Only for values inside `.or()` / `and()` strings: `.eq()`, `.ilike()` and `.filter()` send
 * their value as-is and would search for the quotes too.
 */
export function pgFilterValue(value: string): string {
  return `"${String(value).replace(/"/g, "").replace(/\\+$/, "")}"`;
}
