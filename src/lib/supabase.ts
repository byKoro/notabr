import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

/**
 * Cliente público. A chave anon/publishable pode ficar no navegador:
 * quem protege o banco são as políticas RLS de supabase/schema.sql.
 * Fica null quando as variáveis não foram configuradas.
 */
export const supabase: SupabaseClient | null =
  url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;
