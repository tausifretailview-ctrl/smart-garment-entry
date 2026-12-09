import type { QueryClient } from "@tanstack/react-query";
import { persister } from "@/lib/queryPersister";

/**
 * On logout, forget what the last login saw: the screens' saved reads in memory and the copy on
 * disk (IndexedDB). A phone handed to the next salesman, or a shared shop PC, must not show the
 * previous login's customers, dues or orders before the new login's reads come in.
 */
export async function clearSignedOutData(queryClient: QueryClient | undefined): Promise<void> {
  try {
    void queryClient?.cancelQueries();
    queryClient?.clear();
  } catch {
    /* never block a logout */
  }
  try {
    await persister.removeClient();
  } catch {
    /* never block a logout */
  }
}
