import { describe, expect, it, vi } from "vitest";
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

const VALID = {
  target_state: "BA",
  origin_state: "SP",
  rating: 9,
  comment: "  Praia boa  ",
  token: "tok",
};

function setup(over: { env?: Record<string, string>; turnstile?: unknown; fetchThrows?: boolean; insert?: Deps["insertReview"] } = {}) {
  const env = { TURNSTILE_SECRET_KEY: "segredo", SUPABASE_SERVICE_ROLE_KEY: "service", ...over.env };
  const fetchMock = vi.fn(async () => {
    if (over.fetchThrows) throw new Error("rede");
    return new Response(JSON.stringify(over.turnstile ?? { success: true }));
  });
  const insertReview = vi.fn(over.insert ?? (async () => ({ data: ROW, error: null })));
  const handler = createHandler({
    env: (k) => env[k as keyof typeof env],
    fetch: fetchMock as unknown as typeof fetch,
    insertReview,
  });
  return { handler, fetchMock, insertReview };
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
