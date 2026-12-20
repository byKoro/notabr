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
//   VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY = par de chaves da notificação do
//   navegador (a pública é a mesma de NEXT_PUBLIC_VAPID_PUBLIC_KEY no site).
//   Sem elas, os avisos aparecem só no sininho do site.
//   VAPID_SUBJECT = contato para os serviços de push (padrão: endereço do site).
// Arquivos da função: index.ts, handler.ts e webpush.ts.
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
    // reply_review grava a resposta, o autor e os avisos da conversa
    replyReview: (key, voter, reviewId, comment, origin) =>
      db(key).rpc("reply_review", {
        p_voter: voter,
        p_review: reviewId,
        p_origin: origin,
        p_comment: comment,
      }),
    listNotifications: (key, voter, markRead) =>
      db(key).rpc("list_notifications", { p_voter: voter, p_mark_read: markRead }),
    savePush: (key, voter, sub) =>
      db(key)
        .from("push_subscriptions")
        .upsert({ endpoint: sub.endpoint, voter, p256dh: sub.p256dh, auth: sub.auth }),
    deletePush: (key, endpoint, voter) => {
      let q = db(key).from("push_subscriptions").delete().eq("endpoint", endpoint);
      if (voter) q = q.eq("voter", voter);
      return q;
    },
    // as notificações do navegador saem depois da resposta, sem atrasar quem respondeu
    waitUntil: (p) => {
      // deno-lint-ignore no-explicit-any
      const rt = (globalThis as any).EdgeRuntime;
      if (rt?.waitUntil) rt.waitUntil(p);
      else p.catch(() => {});
    },
    // react_review devolve as contagens novas, ou nenhuma linha se a avaliação não existe
    reactReview: (key, voter, reviewId, value) =>
      db(key)
        .rpc("react_review", { p_voter: voter, p_review: reviewId, p_value: value })
        .maybeSingle(),
  }),
);
