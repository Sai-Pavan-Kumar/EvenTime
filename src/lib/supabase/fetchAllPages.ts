// Supabase returns at most 1,000 rows per request and drops the rest without an error. Reading in
// pages means growth can never silently push rows (the newest events, sorted last) off a list.
const SUPABASE_PAGE_SIZE = 1000;

type PageResult<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

export async function fetchAllPages<T>(fetchPage: (from: number, to: number) => PageResult<T>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += SUPABASE_PAGE_SIZE) {
    const { data, error } = await fetchPage(from, from + SUPABASE_PAGE_SIZE - 1);
    // Throwing keeps the last good cached list instead of caching an empty one.
    if (error) throw new Error(`Supabase paged read failed: ${error.message}`);
    rows.push(...(data || []));
    if (!data || data.length < SUPABASE_PAGE_SIZE) return rows;
  }
}
