// Recebe uma avaliação do site, confere o "não sou um robô" (Cloudflare Turnstile)
// e só então grava no banco. O navegador não consegue gravar direto na tabela.
//
// Segredo necessário (Supabase → Edge Functions → Secrets):
//   TURNSTILE_SECRET_KEY = chave secreta do widget no Cloudflare
import { createClient } from "npm:@supabase/supabase-js@2";

const UFS = new Set([
  "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA",
  "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO",
]);

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });

function adminKey(): string | undefined {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    if (keys.default) return keys.default;
  } catch {
    /* usa a chave legada abaixo */
  }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? undefined;
}

async function verifyHuman(token: string, ip: string | null) {
  const secret = Deno.env.get("TURNSTILE_SECRET_KEY");
  if (!secret) return { ok: false, reason: "verificacao_nao_configurada" };
  const form = new FormData();
  form.append("secret", secret);
  form.append("response", token);
  if (ip) form.append("remoteip", ip);
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: form,
    });
    const data = await res.json();
    return { ok: data.success === true, reason: (data["error-codes"] ?? []).join(",") };
  } catch {
    return { ok: false, reason: "falha_ao_verificar" };
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json(405, { error: "Método não permitido" });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "Corpo inválido" });
  }

  const target = String(body.target_state ?? "");
  const origin = String(body.origin_state ?? "");
  const rating = Number(body.rating);
  const comment = String(body.comment ?? "").trim();
  const token = String(body.token ?? "");

  if (!UFS.has(target) || !UFS.has(origin)) return json(400, { error: "UF inválida" });
  if (!Number.isInteger(rating) || rating < 1 || rating > 10) {
    return json(400, { error: "Nota inválida" });
  }
  if (comment.length < 3 || comment.length > 280) {
    return json(400, { error: "Comentário deve ter de 3 a 280 caracteres" });
  }
  if (!token) return json(403, { error: "Confirme que você não é um robô" });

  const ip =
    req.headers.get("cf-connecting-ip") ??
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    null;
  const human = await verifyHuman(token, ip);
  if (!human.ok) {
    return json(403, { error: "Verificação falhou, tente de novo", reason: human.reason });
  }

  const key = adminKey();
  if (!key) return json(500, { error: "Servidor sem chave configurada" });
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, key, {
    auth: { persistSession: false },
  });

  const { data, error } = await supabase
    .from("reviews")
    .insert({ target_state: target, origin_state: origin, rating, comment })
    .select("id, target_state, origin_state, rating, comment, created_at")
    .single();

  if (error) return json(500, { error: "Não foi possível salvar" });
  return json(200, data);
});
