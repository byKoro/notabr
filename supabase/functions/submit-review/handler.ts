// Lógica da função submit-review, separada de index.ts para poder ser testada
// sem Deno e sem rede: tudo que vem de fora (segredos, fetch, banco) entra por `deps`.

import { isPushEndpoint, sendPush, type PushSubscription, type VapidKeys } from "./webpush.ts";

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
  /**
   * Grava uma resposta, guarda o autor (`voter`) e avisa a conversa. data =
   * { reply, target_state, pushes }: a linha criada, o estado da avaliação e as
   * assinaturas de navegador de quem foi avisado.
   */
  replyReview: (
    key: string,
    voter: string | null,
    reviewId: string,
    comment: string,
    origin: string,
  ) => Promise<InsertResult>;
  /** Avisos do aparelho (mais novos primeiro); markRead marca todos como lidos. */
  listNotifications: (key: string, voter: string, markRead: boolean) => Promise<InsertResult>;
  /** Guarda (ou troca o dono de) uma assinatura de notificação do navegador. */
  savePush: (key: string, voter: string, sub: PushSubscription) => Promise<InsertResult>;
  /** Apaga uma assinatura; com voter, só se for desse aparelho. */
  deletePush: (key: string, endpoint: string, voter: string | null) => Promise<InsertResult>;
  /** Deixa um trabalho terminar depois da resposta (EdgeRuntime.waitUntil). */
  waitUntil?: (p: Promise<unknown>) => void;
  /**
   * Marca o voto do aparelho (1, -1 ou 0 para tirar) e devolve as contagens
   * novas, ou data nulo se a avaliação não existe.
   */
  reactReview: (key: string, voter: string, reviewId: string, value: number) => Promise<InsertResult>;
};

/** Código do Postgres para chave estrangeira inválida: a avaliação não existe. */
export const FOREIGN_KEY_VIOLATION = "23503";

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
/** As avaliações também têm UUID como id. */
const UUID_RE = DEVICE_RE;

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

    // Sem action (ou "review"): avaliação nova, como sempre foi.
    if (body.action === "reply") return reply(deps, req, body);
    if (body.action === "react") return react(deps, body);
    if (body.action === "notifications") return notifications(deps, body);
    if (body.action === "push_subscribe") return pushSubscribe(deps, body);
    if (body.action === "push_unsubscribe") return pushUnsubscribe(deps, body);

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

    const human = await verifyHuman(deps, token, clientIp(req));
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

function clientIp(req: Request) {
  return (
    req.headers.get("cf-connecting-ip") ??
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    null
  );
}

/** Resposta a uma avaliação: estado de quem responde, texto de 3 a 280 caracteres e "não sou um robô". */
async function reply(deps: Deps, req: Request, body: Record<string, unknown>) {
  const reviewId = String(body.review_id ?? "");
  const origin = String(body.origin_state ?? "");
  const comment = String(body.comment ?? "").trim();
  const token = String(body.token ?? "");

  if (!UUID_RE.test(reviewId)) return json(400, { error: "Avaliação inválida" });
  if (!UFS.has(origin)) return json(400, { error: "Diga de qual estado você é" });
  if (comment.length < 3 || comment.length > 280) {
    return json(400, { error: "Resposta deve ter de 3 a 280 caracteres" });
  }
  if (!token) return json(403, { error: "Confirme que você não é um robô" });

  const human = await verifyHuman(deps, token, clientIp(req));
  if (!human.ok) {
    return json(403, { error: "Verificação falhou, tente de novo", reason: human.reason });
  }

  const key = adminKey(deps.env);
  if (!key) return json(500, { error: "Servidor sem chave configurada" });

  // Versões antigas do site não mandam o aparelho: a resposta entra sem autor
  // (quem escreveu não é avisado das próximas respostas).
  const device = typeof body.device === "string" && DEVICE_RE.test(body.device) ? body.device : null;
  const voter = await voterHash(device, deps.env("VOTER_HASH_SECRET") || key);

  const { data, error } = await deps.replyReview(key, voter, reviewId.toLowerCase(), comment, origin);
  if (error?.code === FOREIGN_KEY_VIOLATION) return json(404, { error: "Avaliação não encontrada" });
  if (error || !data) return json(500, { error: "Não foi possível salvar" });

  const out = data as { reply: Record<string, unknown>; target_state?: string; pushes?: PushSubscription[] };
  const pushes = (out.pushes ?? []).filter((p) => isPushEndpoint(p.endpoint));
  if (pushes.length > 0) {
    const job = notifyPushes(deps, key, pushes, {
      title: `Nova resposta · ${out.target_state ?? "NotaBR"}`,
      body: `De ${origin}: ${comment.length > 120 ? `${comment.slice(0, 119)}…` : comment}`,
      review_id: reviewId.toLowerCase(),
    });
    if (deps.waitUntil) deps.waitUntil(job);
    else await job;
  }
  return json(200, out.reply);
}

export function vapidKeys(env: Deps["env"]): VapidKeys | null {
  const publicKey = env("VAPID_PUBLIC_KEY");
  const privateKey = env("VAPID_PRIVATE_KEY");
  if (!publicKey || !privateKey) return null;
  return { publicKey, privateKey, subject: env("VAPID_SUBJECT") || "https://bykoro.github.io/notabr/" };
}

/** Manda as notificações do navegador; assinaturas mortas (404/410) são apagadas. */
async function notifyPushes(deps: Deps, key: string, subs: PushSubscription[], data: unknown) {
  const keys = vapidKeys(deps.env);
  if (!keys) return;
  await Promise.allSettled(
    subs.map(async (s) => {
      const status = await sendPush(deps.fetch, s, data, keys);
      if (status === 404 || status === 410) await deps.deletePush(key, s.endpoint, null);
    }),
  );
}

function deviceOf(body: Record<string, unknown>) {
  return typeof body.device === "string" && DEVICE_RE.test(body.device) ? body.device : null;
}

/** Avisos de resposta deste aparelho, para o sininho. mark_read: true marca todos como lidos. */
async function notifications(deps: Deps, body: Record<string, unknown>) {
  const device = deviceOf(body);
  if (!device) return json(400, { error: "Aparelho inválido" });
  const key = adminKey(deps.env);
  if (!key) return json(500, { error: "Servidor sem chave configurada" });
  const voter = (await voterHash(device, deps.env("VOTER_HASH_SECRET") || key))!;
  const { data, error } = await deps.listNotifications(key, voter, body.mark_read === true);
  if (error) return json(500, { error: "Não foi possível carregar os avisos" });
  return json(200, { items: data ?? [] });
}

const B64URL_RE = /^[A-Za-z0-9_-]+$/;

/** Liga a notificação do navegador: guarda a assinatura ligada ao aparelho. */
async function pushSubscribe(deps: Deps, body: Record<string, unknown>) {
  const device = deviceOf(body);
  if (!device) return json(400, { error: "Aparelho inválido" });
  const sub = body.subscription as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  const endpoint = typeof sub?.endpoint === "string" ? sub.endpoint : "";
  const p256dh = typeof sub?.keys?.p256dh === "string" ? sub.keys.p256dh : "";
  const auth = typeof sub?.keys?.auth === "string" ? sub.keys.auth : "";
  if (
    endpoint.length > 1000 ||
    !isPushEndpoint(endpoint) ||
    !B64URL_RE.test(p256dh) ||
    p256dh.length !== 87 ||
    !B64URL_RE.test(auth) ||
    auth.length !== 22
  ) {
    return json(400, { error: "Assinatura inválida" });
  }
  const key = adminKey(deps.env);
  if (!key) return json(500, { error: "Servidor sem chave configurada" });
  const voter = (await voterHash(device, deps.env("VOTER_HASH_SECRET") || key))!;
  const { error } = await deps.savePush(key, voter, { endpoint, p256dh, auth });
  if (error) return json(500, { error: "Não foi possível salvar" });
  return json(200, { ok: true });
}

/** Desliga a notificação do navegador deste aparelho. */
async function pushUnsubscribe(deps: Deps, body: Record<string, unknown>) {
  const device = deviceOf(body);
  const endpoint = typeof body.endpoint === "string" ? body.endpoint : "";
  if (!device) return json(400, { error: "Aparelho inválido" });
  if (!endpoint) return json(400, { error: "Assinatura inválida" });
  const key = adminKey(deps.env);
  if (!key) return json(500, { error: "Servidor sem chave configurada" });
  const voter = (await voterHash(device, deps.env("VOTER_HASH_SECRET") || key))!;
  const { error } = await deps.deletePush(key, endpoint, voter);
  if (error) return json(500, { error: "Não foi possível salvar" });
  return json(200, { ok: true });
}

/**
 * Reação 👍 (1) ou 👎 (-1), ou 0 para tirar. Um voto por aparelho por avaliação,
 * pelo mesmo hash do limite diário. Sem "não sou um robô", para ser um clique só.
 */
async function react(deps: Deps, body: Record<string, unknown>) {
  const reviewId = String(body.review_id ?? "");
  const value = body.value;
  const device = typeof body.device === "string" && DEVICE_RE.test(body.device) ? body.device : null;

  if (!UUID_RE.test(reviewId)) return json(400, { error: "Avaliação inválida" });
  if (value !== 1 && value !== -1 && value !== 0) return json(400, { error: "Reação inválida" });
  if (!device) return json(400, { error: "Aparelho inválido" });

  const key = adminKey(deps.env);
  if (!key) return json(500, { error: "Servidor sem chave configurada" });

  const voter = (await voterHash(device, deps.env("VOTER_HASH_SECRET") || key))!;
  const { data, error } = await deps.reactReview(key, voter, reviewId.toLowerCase(), value as number);
  if (error) return json(500, { error: "Não foi possível salvar" });
  if (!data) return json(404, { error: "Avaliação não encontrada" });
  return json(200, data);
}
