// Recebe uma avaliação do site, confere o "não sou um robô" (Cloudflare Turnstile)
// e só então grava no banco. Também recebe respostas e reações 👍/👎 às
// avaliações. O navegador não consegue gravar direto na tabela.
// A lógica fica em handler.ts (testada em handler.test.ts); aqui só ligamos
// os segredos, o fetch e o banco de verdade.
//
// Segredo necessário (Supabase → Edge Functions → Secrets):
//   TURNSTILE_SECRET_KEY = chave secreta do widget no Cloudflare
// Opcional:
//   VOTER_HASH_SECRET = segredo do hash do código do aparelho (limite de uma avaliação por estado
//   por dia). Sem ele, a função usa a chave de servidor no lugar.
import { createClient } from "npm:@supabase/supabase-js@2";
import { createHandler } from "./handler.ts";

const db = (key: string) =>
  createClient(Deno.env.get("SUPABASE_URL")!, key, { auth: { persistSession: false } });

Deno.serve(
  createHandler({
    env: (name) => Deno.env.get(name),
    fetch,
    // submit_review (supabase/schema.sql) marca o voto do dia e grava a
    // avaliação na mesma transação.
    insertReview: (key, review, voter) =>
      db(key)
        .rpc("submit_review", {
          p_voter: voter,
          p_target: review.target_state,
          p_origin: review.origin_state,
          p_rating: review.rating,
          p_comment: review.comment,
        })
        .select("id, target_state, origin_state, rating, comment, created_at")
        .single(),
    insertReply: (key, reviewId, comment, origin) =>
      db(key)
        .from("review_replies")
        .insert({ review_id: reviewId, comment, origin_state: origin })
        .select("id, review_id, origin_state, comment, created_at")
        .single(),
    // react_review devolve as contagens novas, ou nenhuma linha se a avaliação não existe
    reactReview: (key, voter, reviewId, value) =>
      db(key)
        .rpc("react_review", { p_voter: voter, p_review: reviewId, p_value: value })
        .maybeSingle(),
  }),
);
