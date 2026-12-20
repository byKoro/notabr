import { createECDH, randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { b64urlEncode } from "./webpush.ts";
import { adminKey, createHandler, TURNSTILE_URL, voterHash, type Deps } from "./handler.ts";

const ROW = {
  id: "1",
  target_state: "BA",
  origin_state: "SP",
  rating: 9,
  comment: "Praia boa",
  created_at: "2026-12-19T00:00:00Z",
};

const DEVICE = "0b5d6c1e-8f2a-4c3b-9d7e-1a2b3c4d5e6f";
const REVIEW_ID = "7f3e2a10-5b4c-4d3e-8f9a-0b1c2d3e4f5a";
const REPLY = { id: "r1", review_id: REVIEW_ID, origin_state: "SP", comment: "Concordo", created_at: "2026-12-20T00:00:00Z" };

const VALID = {
  target_state: "BA",
  origin_state: "SP",
  rating: 9,
  comment: "  Praia boa  ",
  token: "tok",
};

function setup(
  over: {
    env?: Record<string, string>;
    turnstile?: unknown;
    fetchThrows?: boolean;
    insert?: Deps["insertReview"];
    reply?: Deps["replyReview"];
    list?: Deps["listNotifications"];
    pushFetch?: (url: string) => Response;
    react?: Deps["reactReview"];
  } = {},
) {
  const env = { TURNSTILE_SECRET_KEY: "segredo", SUPABASE_SERVICE_ROLE_KEY: "service", ...over.env };
  const fetchMock = vi.fn(async (url: string | URL | Request) => {
    if (over.fetchThrows) throw new Error("rede");
    if (String(url) !== TURNSTILE_URL) return over.pushFetch?.(String(url)) ?? new Response(null, { status: 201 });
    return new Response(JSON.stringify(over.turnstile ?? { success: true }));
  });
  const insertReview = vi.fn(over.insert ?? (async () => ({ data: ROW, error: null })));
  const replyReview = vi.fn(
    over.reply ?? (async () => ({ data: { reply: REPLY, target_state: "BA", pushes: [] }, error: null })),
  );
  const listNotifications = vi.fn(over.list ?? (async () => ({ data: [], error: null })));
  const savePush = vi.fn(async () => ({ data: null, error: null }));
  const deletePush = vi.fn(async () => ({ data: null, error: null }));
  const reactReview = vi.fn(
    over.react ?? (async () => ({ data: { up_count: 1, down_count: 0 }, error: null })),
  );
  const handler = createHandler({
    env: (k) => env[k as keyof typeof env],
    fetch: fetchMock as unknown as typeof fetch,
    insertReview,
    replyReview,
    reactReview,
    listNotifications,
    savePush,
    deletePush,
  });
  return { handler, fetchMock, insertReview, replyReview, reactReview, listNotifications, savePush, deletePush };
}

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("http://x/submit-review", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

describe("submit-review", () => {
  it("responde ao preflight CORS", async () => {
    const { handler } = setup();
    const res = await handler(new Request("http://x", { method: "OPTIONS" }));
    expect(res.status).toBe(200);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });

  it("recusa métodos que não são POST", async () => {
    const { handler } = setup();
    const res = await handler(new Request("http://x", { method: "GET" }));
    expect(res.status).toBe(405);
  });

  it("recusa corpo que não é JSON", async () => {
    const { handler } = setup();
    expect((await handler(post("{quebrado"))).status).toBe(400);
    expect((await handler(post("null"))).status).toBe(400);
  });

  it.each([
    ["UF de destino inválida", { target_state: "XX" }, "UF inválida"],
    ["UF de origem inválida", { origin_state: "sp" }, "UF inválida"],
    ["nota zero", { rating: 0 }, "Nota inválida"],
    ["nota 11", { rating: 11 }, "Nota inválida"],
    ["nota quebrada", { rating: 7.5 }, "Nota inválida"],
    ["comentário curto", { comment: "  oi  " }, "Comentário deve ter de 3 a 280 caracteres"],
    ["comentário longo", { comment: "a".repeat(281) }, "Comentário deve ter de 3 a 280 caracteres"],
  ])("valida: %s", async (_, patch, error) => {
    const { handler, fetchMock, insertReview } = setup();
    const res = await handler(post({ ...VALID, ...patch }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe(error);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(insertReview).not.toHaveBeenCalled();
  });

  it("exige o token do 'não sou um robô'", async () => {
    const { handler, insertReview } = setup();
    const res = await handler(post({ ...VALID, token: "" }));
    expect(res.status).toBe(403);
    expect(insertReview).not.toHaveBeenCalled();
  });

  it("recusa quando o Cloudflare reprova o token", async () => {
    const { handler, insertReview } = setup({ turnstile: { success: false, "error-codes": ["invalid-input-response"] } });
    const res = await handler(post(VALID));
    expect(res.status).toBe(403);
    expect((await res.json()).reason).toBe("invalid-input-response");
    expect(insertReview).not.toHaveBeenCalled();
  });

  it("recusa quando o Cloudflare não responde", async () => {
    const { handler, insertReview } = setup({ fetchThrows: true });
    const res = await handler(post(VALID));
    expect(res.status).toBe(403);
    expect((await res.json()).reason).toBe("falha_ao_verificar");
    expect(insertReview).not.toHaveBeenCalled();
  });

  it("recusa quando falta o segredo do Turnstile", async () => {
    const { handler, fetchMock } = setup({ env: { TURNSTILE_SECRET_KEY: "" } });
    const res = await handler(post(VALID));
    expect(res.status).toBe(403);
    expect((await res.json()).reason).toBe("verificacao_nao_configurada");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("manda token, segredo e IP para o Cloudflare", async () => {
    const { handler, fetchMock } = setup();
    await handler(post(VALID, { "x-forwarded-for": "1.2.3.4, 10.0.0.1" }));
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(TURNSTILE_URL);
    const form = init.body as FormData;
    expect(form.get("secret")).toBe("segredo");
    expect(form.get("response")).toBe("tok");
    expect(form.get("remoteip")).toBe("1.2.3.4");
  });

  it("dá erro 500 sem chave de servidor", async () => {
    const { handler, insertReview } = setup({ env: { SUPABASE_SERVICE_ROLE_KEY: "" } });
    const res = await handler(post(VALID));
    expect(res.status).toBe(500);
    expect(insertReview).not.toHaveBeenCalled();
  });

  it("grava a avaliação limpa e devolve a linha criada", async () => {
    const { handler, insertReview } = setup();
    const res = await handler(post(VALID));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(ROW);
    expect(insertReview).toHaveBeenCalledWith(
      "service",
      { target_state: "BA", origin_state: "SP", rating: 9, comment: "Praia boa" },
      null,
    );
  });

  it("manda o hash do código do aparelho para o banco, nunca o código", async () => {
    const { handler, insertReview } = setup({ env: { VOTER_HASH_SECRET: "sal" } });
    await handler(post({ ...VALID, device: DEVICE }, { "x-forwarded-for": "1.2.3.4" }));
    const voter = insertReview.mock.calls[0][2];
    expect(voter).toBe(await voterHash(DEVICE, "sal"));
    expect(voter).toMatch(/^[0-9a-f]{64}$/);
  });

  it("não usa o IP: sem código do aparelho (ou inválido) grava sem limite", async () => {
    const { handler, insertReview } = setup();
    await handler(post(VALID, { "x-forwarded-for": "1.2.3.4" }));
    await handler(post({ ...VALID, device: "nao-e-uuid" }, { "x-forwarded-for": "1.2.3.4" }));
    expect(insertReview.mock.calls[0][2]).toBeNull();
    expect(insertReview.mock.calls[1][2]).toBeNull();
  });

  it("avisa com 429 quando a pessoa já avaliou o estado hoje", async () => {
    const { handler } = setup({ insert: async () => ({ data: null, error: { code: "23505" } }) });
    const res = await handler(post({ ...VALID, device: DEVICE }));
    expect(res.status).toBe(429);
    const body = await res.json();
    expect(body.code).toBe("ja_avaliou_hoje");
    expect(body.error).toContain("BA hoje");
  });

  it("dá erro 500 quando o banco falha", async () => {
    const { handler } = setup({ insert: async () => ({ data: null, error: { message: "x" } }) });
    const res = await handler(post(VALID));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe("Não foi possível salvar");
  });
});

describe("voterHash", () => {
  it("é estável por aparelho e segredo, e muda com qualquer um dos dois", async () => {
    const a = await voterHash(DEVICE, "s");
    expect(await voterHash(DEVICE.toUpperCase(), "s")).toBe(a);
    expect(await voterHash(DEVICE.replace("0b", "0c"), "s")).not.toBe(a);
    expect(await voterHash(DEVICE, "t")).not.toBe(a);
    expect(await voterHash(null, "s")).toBeNull();
  });
});

describe("adminKey", () => {
  it("prefere a chave nova de SUPABASE_SECRET_KEYS", () => {
    const env = { SUPABASE_SECRET_KEYS: '{"default":"nova"}', SUPABASE_SERVICE_ROLE_KEY: "legada" };
    expect(adminKey((k) => env[k as keyof typeof env])).toBe("nova");
  });

  it("cai na chave legada se a nova faltar ou estiver quebrada", () => {
    expect(adminKey((k) => ({ SUPABASE_SECRET_KEYS: "{", SUPABASE_SERVICE_ROLE_KEY: "legada" })[k])).toBe("legada");
    expect(adminKey(() => undefined)).toBeUndefined();
  });
});

describe("submit-review: respostas", () => {
  const VALID_REPLY = {
    action: "reply",
    review_id: REVIEW_ID,
    origin_state: "SP",
    comment: "  Concordo  ",
    token: "tok",
  };

  it("grava a resposta sem espaços nas pontas", async () => {
    const { handler, replyReview, insertReview } = setup();
    const res = await handler(post(VALID_REPLY));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(REPLY);
    // sem aparelho (site antigo): grava sem autor
    expect(replyReview).toHaveBeenCalledWith("service", null, REVIEW_ID, "Concordo", "SP");
    expect(insertReview).not.toHaveBeenCalled();
  });

  it("guarda o hash do aparelho de quem respondeu", async () => {
    const { handler, replyReview } = setup();
    await handler(post({ ...VALID_REPLY, device: DEVICE }));
    expect(replyReview.mock.calls[0][1]).toBe(await voterHash(DEVICE, "service"));
  });

  it.each([
    ["id inválido", { review_id: "abc" }, 400],
    ["sem estado", { origin_state: undefined }, 400],
    ["estado inválido", { origin_state: "XX" }, 400],
    ["resposta curta", { comment: " oi " }, 400],
    ["resposta longa", { comment: "a".repeat(281) }, 400],
    ["sem token", { token: "" }, 403],
  ])("recusa: %s", async (_, patch, status) => {
    const { handler, replyReview } = setup();
    expect((await handler(post({ ...VALID_REPLY, ...patch }))).status).toBe(status);
    expect(replyReview).not.toHaveBeenCalled();
  });

  it("exige o não sou um robô", async () => {
    const { handler, replyReview } = setup({ turnstile: { success: false } });
    expect((await handler(post(VALID_REPLY))).status).toBe(403);
    expect(replyReview).not.toHaveBeenCalled();
  });

  it("avisa quando a avaliação não existe", async () => {
    const { handler } = setup({ reply: async () => ({ data: null, error: { code: "23503" } }) });
    expect((await handler(post(VALID_REPLY))).status).toBe(404);
  });
});

describe("submit-review: reações", () => {
  const VALID_REACT = { action: "react", review_id: REVIEW_ID, value: 1, device: DEVICE };

  it("grava com o hash do aparelho e devolve as contagens", async () => {
    const { handler, reactReview, fetchMock } = setup();
    const res = await handler(post(VALID_REACT));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ up_count: 1, down_count: 0 });
    const voter = await voterHash(DEVICE, "service");
    expect(reactReview).toHaveBeenCalledWith("service", voter, REVIEW_ID, 1);
    expect(fetchMock).not.toHaveBeenCalled(); // reação não pede o Turnstile
  });

  it.each([-1, 0])("aceita o valor %s", async (value) => {
    const { handler, reactReview } = setup();
    expect((await handler(post({ ...VALID_REACT, value }))).status).toBe(200);
    expect(reactReview.mock.calls[0][3]).toBe(value);
  });

  it.each([
    ["valor 2", { value: 2 }],
    ["valor texto", { value: "1" }],
    ["sem aparelho", { device: undefined }],
    ["id inválido", { review_id: "1" }],
  ])("recusa: %s", async (_, patch) => {
    const { handler, reactReview } = setup();
    expect((await handler(post({ ...VALID_REACT, ...patch }))).status).toBe(400);
    expect(reactReview).not.toHaveBeenCalled();
  });

  it("avisa quando a avaliação não existe", async () => {
    const { handler } = setup({ react: async () => ({ data: null, error: null }) });
    expect((await handler(post(VALID_REACT))).status).toBe(404);
  });
});

describe("submit-review: avisos de resposta", () => {
  const SUB = {
    endpoint: "https://fcm.googleapis.com/fcm/send/abc",
    p256dh: "B" + "A".repeat(86),
    auth: "A".repeat(22),
  };

  it("lista os avisos do aparelho pelo hash", async () => {
    const items = [{ id: "n1", comment: "Concordo" }];
    const { handler, listNotifications } = setup({ list: async () => ({ data: items, error: null }) });
    const res = await handler(post({ action: "notifications", device: DEVICE, mark_read: true }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ items });
    expect(listNotifications).toHaveBeenCalledWith("service", await voterHash(DEVICE, "service"), true);
  });

  it("exige o aparelho para listar", async () => {
    const { handler, listNotifications } = setup();
    expect((await handler(post({ action: "notifications" }))).status).toBe(400);
    expect(listNotifications).not.toHaveBeenCalled();
  });

  it("guarda a assinatura do navegador", async () => {
    const { handler, savePush } = setup();
    const res = await handler(
      post({
        action: "push_subscribe",
        device: DEVICE,
        subscription: { endpoint: SUB.endpoint, keys: { p256dh: SUB.p256dh, auth: SUB.auth } },
      }),
    );
    expect(res.status).toBe(200);
    expect(savePush).toHaveBeenCalledWith("service", await voterHash(DEVICE, "service"), SUB);
  });

  it.each([
    ["endpoint desconhecido", { endpoint: "https://evil.example.com/x" }],
    ["chave curta", { p256dh: "abc" }],
    ["auth inválido", { auth: "!".repeat(22) }],
  ])("recusa assinatura: %s", async (_, patch) => {
    const { handler, savePush } = setup();
    const s = { ...SUB, ...patch };
    const res = await handler(
      post({
        action: "push_subscribe",
        device: DEVICE,
        subscription: { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
      }),
    );
    expect(res.status).toBe(400);
    expect(savePush).not.toHaveBeenCalled();
  });

  it("desliga só a assinatura deste aparelho", async () => {
    const { handler, deletePush } = setup();
    const res = await handler(post({ action: "push_unsubscribe", device: DEVICE, endpoint: SUB.endpoint }));
    expect(res.status).toBe(200);
    expect(deletePush).toHaveBeenCalledWith("service", SUB.endpoint, await voterHash(DEVICE, "service"));
  });
});

describe("submit-review: notificação do navegador ao responder", () => {
  async function vapidEnv() {
    const k = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
      "sign",
    ])) as CryptoKeyPair;
    const jwk = await crypto.subtle.exportKey("jwk", k.privateKey);
    const raw = new Uint8Array(await crypto.subtle.exportKey("raw", k.publicKey));
    return { VAPID_PUBLIC_KEY: b64urlEncode(raw), VAPID_PRIVATE_KEY: jwk.d! };
  }
  function browserSub(endpoint: string) {
    const ecdh = createECDH("prime256v1");
    ecdh.generateKeys();
    return { endpoint, p256dh: b64urlEncode(ecdh.getPublicKey()), auth: b64urlEncode(randomBytes(16)) };
  }
  const reply = {
    action: "reply",
    review_id: REVIEW_ID,
    origin_state: "RJ",
    comment: "Discordo totalmente",
    token: "tok",
    device: DEVICE,
  };

  it("avisa as assinaturas devolvidas e apaga as mortas", async () => {
    const ok = browserSub("https://fcm.googleapis.com/fcm/send/vivo");
    const dead = browserSub("https://updates.push.services.mozilla.com/wpush/v2/morto");
    const evil = browserSub("https://evil.example.com/x");
    const { handler, fetchMock, deletePush } = setup({
      env: await vapidEnv(),
      reply: async () => ({
        data: { reply: REPLY, target_state: "BA", pushes: [ok, dead, evil] },
        error: null,
      }),
      pushFetch: (url) => new Response(null, { status: url.includes("morto") ? 410 : 201 }),
    });
    const res = await handler(post(reply));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(REPLY);
    const urls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(urls).toContain(ok.endpoint);
    expect(urls).toContain(dead.endpoint);
    expect(urls).not.toContain(evil.endpoint);
    expect(deletePush).toHaveBeenCalledTimes(1);
    expect(deletePush).toHaveBeenCalledWith("service", dead.endpoint, null);
  });

  it("sem chaves VAPID, só grava (aviso fica no sininho)", async () => {
    const { handler, fetchMock } = setup({
      reply: async () => ({
        data: { reply: REPLY, target_state: "BA", pushes: [browserSub("https://fcm.googleapis.com/x")] },
        error: null,
      }),
    });
    expect((await handler(post(reply))).status).toBe(200);
    expect(fetchMock.mock.calls.map((c) => String(c[0]))).toEqual([TURNSTILE_URL]);
  });
});
