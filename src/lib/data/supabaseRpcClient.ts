import { supabase } from "@/integrations/supabase/client";

/**
 * A deliberately shallow view of the Supabase client's `rpc` method.
 *
 * `ReturnType<typeof supabase.rpc>` makes the compiler instantiate the whole
 * generated function map, which trips TS2589 ("type instantiation is
 * excessively deep and possibly infinite") on the stock report screens. Every
 * caller here only reads `data` and `error` and then narrows `data` itself, so
 * this narrow shape is enough and keeps type-checking cheap.
 */
export type RpcResult = {
  data: unknown;
  error: { message: string } | null;
};

export type RpcClient = {
  rpc: (fn: string, args: Record<string, unknown>) => Promise<RpcResult>;
};

/** The live Supabase client, seen only through `rpc`. */
export const rpcClient = supabase as unknown as RpcClient;
