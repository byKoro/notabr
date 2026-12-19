// Recebe uma avaliação do site, confere o "não sou um robô" (Cloudflare Turnstile)
// e só então grava no banco. O navegador não consegue gravar direto na tabela.
// A lógica fica em handler.ts (testada em handler.test.ts); aqui só ligamos
// os segredos, o fetch e o banco de verdade.
//
// Segredo necessário (Supabase → Edge Functions → Secrets):
//   TURNSTILE_SECRET_KEY = chave secreta do widget no Cloudflare
import { createClient } from "npm:@supabase/supabase-js@2";
import { createHandler } from "./handler.ts";

Deno.serve(
  createHandler({
    env: (name) => Deno.env.get(name),
    fetch,
    insertReview: (key, review) =>
      createClient(Deno.env.get("SUPABASE_URL")!, key, { auth: { persistSession: false } })
        .from("reviews")
        .insert(review)
        .select("id, target_state, origin_state, rating, comment, created_at")
        .single(),
  }),
);
