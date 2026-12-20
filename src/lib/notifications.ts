import { isUF, type UF } from "./states";
import { deviceId, existingDeviceId } from "./daily-limit";
import { callFunction } from "./interactions";

// Avisos de resposta. O site não tem login: quem escreveu uma avaliação ou uma
// resposta é reconhecido pelo código do aparelho (o mesmo do limite diário).
// - Sininho: o site pergunta à função submit-review quais avisos o aparelho tem.
// - Notificação do navegador (Web Push): a pessoa permite uma vez e o aviso
//   chega mesmo com o site fechado. No iPhone/iPad só com o site instalado na
//   Tela de Início (iOS 16.4+).

export type Notice = {
  id: string;
  review_id: string;
  target_state: UF;
  origin_state: UF | null;
  comment: string;
  /** true: responderam a avaliação da pessoa; false: a uma conversa em que ela respondeu. */
  own_review: boolean;
  created_at: string;
  read: boolean;
};

export function toNotice(row: Record<string, unknown>): Notice | null {
  if (!row || typeof row.comment !== "string" || !row.id || !isUF(row.target_state)) return null;
  return {
    id: String(row.id),
    review_id: String(row.review_id),
    target_state: row.target_state,
    origin_state: isUF(row.origin_state) ? row.origin_state : null,
    comment: row.comment,
    own_review: row.own_review === true,
    created_at: String(row.created_at),
    read: row.read === true,
  };
}

export const unreadCount = (items: Notice[]) => items.filter((n) => !n.read).length;

/** Título do aviso, igual no sininho e na notificação. */
export const noticeTitle = (n: Pick<Notice, "own_review" | "target_state">) =>
  n.own_review
    ? `Responderam sua avaliação de ${n.target_state}`
    : `Nova resposta na conversa sobre ${n.target_state}`;

/**
 * Avisos deste aparelho, mais novos primeiro. Aparelho que nunca escreveu nada
 * não tem avisos, e nem chega a perguntar ao servidor.
 */
export async function fetchNotices(markRead = false): Promise<Notice[]> {
  const device = existingDeviceId();
  if (!device) return [];
  const data = await callFunction({ action: "notifications", device, mark_read: markRead });
  const items = Array.isArray(data.items) ? (data.items as Record<string, unknown>[]) : [];
  return items.map(toNotice).filter((n): n is Notice => n !== null);
}

// ---------------------------------------------------------------------------
// Notificação do navegador

export const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";
const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export type PushState =
  /** navegador sem suporte, ou chave não configurada */
  | "unsupported"
  /** iPhone/iPad fora da Tela de Início: só funciona depois de instalar */
  | "needs-install"
  /** a pessoa bloqueou as notificações do site */
  | "denied"
  | "off"
  | "on";

export function isIOS(ua = typeof navigator === "undefined" ? "" : navigator.userAgent) {
  return /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && typeof document !== "undefined" && "ontouchend" in document);
}

function isStandalone() {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function pushSupported() {
  return (
    VAPID_PUBLIC_KEY !== "" &&
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

async function registration() {
  return navigator.serviceWorker.register(`${BASE}/sw.js`, { scope: `${BASE}/` });
}

export async function pushState(): Promise<PushState> {
  if (typeof window === "undefined") return "unsupported";
  if (isIOS() && !isStandalone()) return VAPID_PUBLIC_KEY ? "needs-install" : "unsupported";
  if (!pushSupported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  if (Notification.permission !== "granted") return "off";
  const reg = await navigator.serviceWorker.getRegistration(`${BASE}/`);
  const sub = await reg?.pushManager.getSubscription();
  return sub ? "on" : "off";
}

function keyBytes(b64url: string) {
  const b64 = b64url.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64url.length + 3) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

/** Pede a permissão (precisa vir de um clique) e liga a notificação. */
export async function enablePush(): Promise<PushState> {
  if (!pushSupported()) return "unsupported";
  const permission = await Notification.requestPermission();
  if (permission === "denied") return "denied";
  if (permission !== "granted") return "off";
  const device = deviceId();
  if (!device) throw new Error("Seu navegador bloqueou o armazenamento local");
  const reg = await registration();
  await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(VAPID_PUBLIC_KEY),
    }));
  await callFunction({ action: "push_subscribe", device, subscription: sub.toJSON() });
  return "on";
}

export async function disablePush(): Promise<PushState> {
  if (!pushSupported()) return "unsupported";
  const reg = await navigator.serviceWorker.getRegistration(`${BASE}/`);
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    const device = existingDeviceId();
    if (device) {
      await callFunction({ action: "push_unsubscribe", device, endpoint: sub.endpoint }).catch(() => {});
    }
    await sub.unsubscribe();
  }
  return "off";
}

const ASKED_KEY = "notabr:push-perguntado";

/**
 * true na primeira vez que vale oferecer a notificação depois de a pessoa
 * escrever algo: navegador com suporte, permissão ainda não pedida, e ainda
 * não oferecemos antes.
 */
export function shouldOfferPush(): boolean {
  try {
    if (!pushSupported() || Notification.permission !== "default") return false;
    if (isIOS() && !isStandalone()) return false;
    if (localStorage.getItem(ASKED_KEY)) return false;
    localStorage.setItem(ASKED_KEY, "1");
    return true;
  } catch {
    return false;
  }
}
