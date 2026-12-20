import { createECDH, randomBytes } from "node:crypto";
// @ts-expect-error: http_ece não tem tipos; usado só para conferir a cifra com outra implementação
import ece from "http_ece";
import { describe, expect, it, vi } from "vitest";
import {
  b64urlDecode,
  b64urlEncode,
  encryptPayload,
  isPushEndpoint,
  sendPush,
  vapidJwt,
  type VapidKeys,
} from "./webpush.ts";

/** Par de chaves VAPID no formato dos segredos da função. */
async function makeVapid(): Promise<VapidKeys> {
  const k = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
  ])) as CryptoKeyPair;
  const jwk = await crypto.subtle.exportKey("jwk", k.privateKey);
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", k.publicKey));
  return { publicKey: b64urlEncode(raw), privateKey: jwk.d!, subject: "mailto:teste@example.com" };
}

/** Navegador de mentira: chaves p256dh/auth como o PushManager entrega. */
function makeBrowser() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = randomBytes(16);
  return {
    ecdh,
    auth,
    sub: {
      endpoint: "https://fcm.googleapis.com/fcm/send/abc",
      p256dh: b64urlEncode(ecdh.getPublicKey()),
      auth: b64urlEncode(auth),
    },
  };
}

describe("webpush", () => {
  it("base64url vai e volta", () => {
    const b = new Uint8Array([0, 251, 255, 1, 2]);
    expect(b64urlDecode(b64urlEncode(b))).toEqual(b);
  });

  it("cifra de um jeito que outra implementação (http_ece) decifra", async () => {
    const { ecdh, auth, sub } = makeBrowser();
    const body = await encryptPayload(sub, new TextEncoder().encode('{"oi":"olá"}'));
    const plain = ece.decrypt(Buffer.from(body), {
      version: "aes128gcm",
      privateKey: ecdh,
      authSecret: auth,
    });
    expect(plain.toString("utf8")).toBe('{"oi":"olá"}');
  });

  it("assina o JWT VAPID com a chave pública que vai no cabeçalho", async () => {
    const keys = await makeVapid();
    const jwt = await vapidJwt("https://fcm.googleapis.com", keys, 1_000_000_000_000);
    const [h, p, s] = jwt.split(".");
    expect(JSON.parse(new TextDecoder().decode(b64urlDecode(h)))).toEqual({ typ: "JWT", alg: "ES256" });
    expect(JSON.parse(new TextDecoder().decode(b64urlDecode(p)))).toEqual({
      aud: "https://fcm.googleapis.com",
      exp: 1_000_000_000 + 12 * 3600,
      sub: "mailto:teste@example.com",
    });
    const pub = await crypto.subtle.importKey(
      "raw",
      b64urlDecode(keys.publicKey),
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    const ok = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      pub,
      b64urlDecode(s),
      new TextEncoder().encode(`${h}.${p}`),
    );
    expect(ok).toBe(true);
  });

  it("manda para o endpoint com os cabeçalhos do Web Push", async () => {
    const keys = await makeVapid();
    const { ecdh, auth, sub } = makeBrowser();
    const fetchMock = vi.fn(async () => new Response(null, { status: 201 }));
    const status = await sendPush(fetchMock as unknown as typeof fetch, sub, { a: 1 }, keys);
    expect(status).toBe(201);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(sub.endpoint);
    const headers = init.headers as Record<string, string>;
    expect(headers["Content-Encoding"]).toBe("aes128gcm");
    expect(headers.Authorization).toMatch(new RegExp(`^vapid t=[\\w-]+\\.[\\w-]+\\.[\\w-]+, k=${keys.publicKey}$`));
    const plain = ece.decrypt(Buffer.from(init.body as Uint8Array), {
      version: "aes128gcm",
      privateKey: ecdh,
      authSecret: auth,
    });
    expect(JSON.parse(plain.toString())).toEqual({ a: 1 });
  });

  it.each([
    ["https://fcm.googleapis.com/fcm/send/x", true],
    ["https://updates.push.services.mozilla.com/wpush/v2/x", true],
    ["https://web.push.apple.com/x", true],
    ["https://wns2-bn3p.notify.windows.com/w/?token=x", true],
    ["http://fcm.googleapis.com/x", false],
    ["https://evil.example.com/x", false],
    ["https://fcm.googleapis.com.evil.com/x", false],
    ["não é url", false],
  ])("isPushEndpoint(%s) = %s", (url, ok) => {
    expect(isPushEndpoint(url)).toBe(ok);
  });
});
