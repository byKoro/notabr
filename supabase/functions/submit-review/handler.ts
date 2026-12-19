// Lógica da função submit-review, separada de index.ts para poder ser testada
// sem Deno e sem rede: tudo que vem de fora (segredos, fetch, banco) entra por `deps`.

export const UFS = new Set([
  "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA",
  "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO",
]);

export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export const TURNSTILE_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export type NewReview = {
  target_state: string;
  origin_state: string;
  rating: number;
  comment: string;
};

export type InsertResult = { data: unknown; error: { code?: string } | null };

/** Código do Postgres para chave duplicada: a pessoa já avaliou o estado hoje. */
export const UNIQUE_VIOLATION = "23505";

export type Deps = {
  /** Lê um segredo/variável de ambiente. */
  env: (name: string) => string | undefined;
  /** fetch usado para falar com o Cloudflare. */
  fetch: typeof fetch;
  /**
   * Grava no banco com a chave de servidor e devolve a linha criada. `voter` é o
   * hash do código do aparelho: o banco recusa (23505) um segundo voto no mesmo estado no mesmo dia.
   */
  insertReview: (key: string, review: NewReview, voter: string | null) => Promise<InsertResult>;
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });

export function adminKey(env: Deps["env"]): string | undefined {
  try {
    const keys = JSON.parse(env("SUPABASE_SECRET_KEYS") ?? "{}");
    if (keys.default) return keys.default;
  } catch {
    /* usa a chave legada abaixo */
  }
  return env("SUPABASE_SERVICE_ROLE_KEY") ?? undefined;
}

/** Código do aparelho: um UUID que o site cria e guarda no navegador. */
export const DEVICE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Identifica o aparelho sem guardar o código dele: HMAC-SHA256 do código com um
 * segredo do servidor (VOTER_HASH_SECRET, ou a própria chave de servidor).
 */
export async function voterHash(device: string | null, secret: string): Promise<string | null> {
  if (!device) return null;
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(device.toLowerCase())));
  return Array.from(sig, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function verifyHuman(deps: Deps, token: string, ip: string | null) {
  const secret = deps.env("TURNSTILE_SECRET_KEY");
  if (!secret) return { ok: false, reason: "verificacao_nao_configurada" };
  const form = new FormData();
  form.append("secret", secret);
  form.append("response", token);
  if (ip) form.append("remoteip", ip);
  try {
    const res = await deps.fetch(TURNSTILE_URL, { method: "POST", body: form });
    const data = await res.json();
    return { ok: data.success === true, reason: (data["error-codes"] ?? []).join(",") };
  } catch {
    return { ok: false, reason: "falha_ao_verificar" };
  }
}

export function createHandler(deps: Deps) {
  return async (req: Request): Promise<Response> => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
    if (req.method !== "POST") return json(405, { error: "Método não permitido" });

    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return json(400, { error: "Corpo inválido" });
    }
    if (!body || typeof body !== "object") return json(400, { error: "Corpo inválido" });

    const target = String(body.target_state ?? "");
    const origin = String(body.origin_state ?? "");
    const rating = Number(body.rating);
    const comment = String(body.comment ?? "").trim();
    const token = String(body.token ?? "");
    // Versões antigas do site não mandam o código do aparelho: gravam sem limite.
    const device = typeof body.device === "string" && DEVICE_RE.test(body.device) ? body.device : null;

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
    const human = await verifyHuman(deps, token, ip);
    if (!human.ok) {
      return json(403, { error: "Verificação falhou, tente de novo", reason: human.reason });
    }

    const key = adminKey(deps.env);
    if (!key) return json(500, { error: "Servidor sem chave configurada" });

    const voter = await voterHash(device, deps.env("VOTER_HASH_SECRET") || key);
    const { data, error } = await deps.insertReview(
      key,
      { target_state: target, origin_state: origin, rating, comment },
      voter,
    );
    if (error?.code === UNIQUE_VIOLATION) {
      return json(429, {
        error: `Você já avaliou ${target} hoje. Volte amanhã para avaliar de novo!`,
        code: "ja_avaliou_hoje",
      });
    }
    if (error) return json(500, { error: "Não foi possível salvar" });
    return json(200, data);
  };
}
