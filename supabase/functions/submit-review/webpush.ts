// Notificação do navegador (Web Push) só com WebCrypto, sem biblioteca: roda
// igual no Deno da Edge Function e no Node dos testes.
// - Cabeçalho VAPID (RFC 8292): um JWT ES256 assinado com a chave do servidor.
// - Conteúdo cifrado com aes128gcm (RFC 8291 + RFC 8188), só o navegador lê.

export type PushSubscription = { endpoint: string; p256dh: string; auth: string };

export type VapidKeys = {
  /** Chave pública P-256 crua (65 bytes) em base64url; é a mesma que o site usa. */
  publicKey: string;
  /** Parte privada "d" (32 bytes) em base64url. */
  privateKey: string;
  /** Contato exigido pelos serviços de push: "mailto:..." ou "https://...". */
  subject: string;
};

const enc = new TextEncoder();

export function b64urlEncode(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64urlDecode(s: string): Uint8Array {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of parts) {
    out.set(p, i);
    i += p.length;
  }
  return out;
}

async function hmac(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, data));
}

/** JWT ES256 para o cabeçalho Authorization (vale 12 horas). */
export async function vapidJwt(audience: string, keys: VapidKeys, now = Date.now()): Promise<string> {
  const pub = b64urlDecode(keys.publicKey);
  if (pub.length !== 65 || pub[0] !== 4) throw new Error("VAPID_PUBLIC_KEY inválida");
  const key = await crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      d: keys.privateKey,
      x: b64urlEncode(pub.slice(1, 33)),
      y: b64urlEncode(pub.slice(33, 65)),
      ext: true,
    },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const header = b64urlEncode(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const payload = b64urlEncode(
    enc.encode(
      JSON.stringify({ aud: audience, exp: Math.floor(now / 1000) + 12 * 3600, sub: keys.subject }),
    ),
  );
  const unsigned = `${header}.${payload}`;
  // WebCrypto já devolve a assinatura no formato r||s que o JWS pede
  const sig = new Uint8Array(
    await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(unsigned)),
  );
  return `${unsigned}.${b64urlEncode(sig)}`;
}

/** Cifra `payload` para uma assinatura (corpo aes128gcm com um registro só). */
export async function encryptPayload(
  sub: Pick<PushSubscription, "p256dh" | "auth">,
  payload: Uint8Array,
): Promise<Uint8Array> {
  const uaPublic = b64urlDecode(sub.p256dh);
  const authSecret = b64urlDecode(sub.auth);

  const asKeys = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
    "deriveBits",
  ])) as CryptoKeyPair;
  const asPublic = new Uint8Array(await crypto.subtle.exportKey("raw", asKeys.publicKey));
  const uaKey = await crypto.subtle.importKey(
    "raw",
    uaPublic,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, asKeys.privateKey, 256),
  );

  // RFC 8291 §3.4: segredo de entrada a partir do ECDH e do auth do navegador
  const prkKey = await hmac(authSecret, ecdhSecret);
  const keyInfo = concat(enc.encode("WebPush: info\0"), uaPublic, asPublic, new Uint8Array([1]));
  const ikm = await hmac(prkKey, keyInfo);

  // RFC 8188: chave e nonce do conteúdo
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, concat(enc.encode("Content-Encoding: aes128gcm\0"), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, concat(enc.encode("Content-Encoding: nonce\0"), new Uint8Array([1])))).slice(0, 12);

  const aes = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonce },
      aes,
      concat(payload, new Uint8Array([2])), // 2 = último registro
    ),
  );

  const header = new Uint8Array(16 + 4 + 1 + asPublic.length);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = asPublic.length;
  header.set(asPublic, 21);
  return concat(header, cipher);
}

/**
 * Manda uma notificação. Devolve o status HTTP do serviço de push:
 * 201 = entregue; 404 ou 410 = assinatura morta (a pessoa desativou), apagar.
 */
export async function sendPush(
  fetchFn: typeof fetch,
  sub: PushSubscription,
  data: unknown,
  keys: VapidKeys,
): Promise<number> {
  const url = new URL(sub.endpoint);
  const jwt = await vapidJwt(url.origin, keys);
  const body = await encryptPayload(sub, enc.encode(JSON.stringify(data)));
  const res = await fetchFn(sub.endpoint, {
    method: "POST",
    headers: {
      Authorization: `vapid t=${jwt}, k=${keys.publicKey}`,
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: String(24 * 3600),
      Urgency: "normal",
    },
    body,
  });
  return res.status;
}

/** Serviços de push conhecidos: não deixa a função mandar requisição para qualquer endereço. */
export function isPushEndpoint(endpoint: string): boolean {
  let u: URL;
  try {
    u = new URL(endpoint);
  } catch {
    return false;
  }
  if (u.protocol !== "https:") return false;
  const h = u.hostname;
  return (
    h === "fcm.googleapis.com" ||
    h === "android.googleapis.com" ||
    h.endsWith(".push.services.mozilla.com") ||
    h.endsWith(".notify.windows.com") ||
    h === "web.push.apple.com" ||
    h.endsWith(".push.apple.com")
  );
}
