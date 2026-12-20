import { useSyncExternalStore } from "react";
import type { UF } from "./states";

// Uma avaliação por estado por dia (horário de Brasília), por aparelho. Cada
// navegador ganha um código aleatório (deviceId) que vai junto da avaliação; a
// função submit-review confere no banco se esse aparelho já avaliou o estado hoje.
// A lista abaixo só lembra os estados já avaliados para avisar antes do envio.

const KEY = "notabr:avaliados";
const DEVICE_KEY = "notabr:aparelho";

/** Código aleatório deste aparelho, criado na primeira avaliação. */
export function deviceId(): string | null {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return null;
  }
}

/** Código do aparelho só se ele já existe (sem criar um novo). */
export function existingDeviceId(): string | null {
  try {
    return localStorage.getItem(DEVICE_KEY);
  } catch {
    return null;
  }
}

const EVENT = "notabr:avaliados";

/** Data de hoje em Brasília, no formato AAAA-MM-DD. */
export function todayBR(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(now);
}

type Stored = { day: string; ufs: string[] };

function read(): Stored {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "null") as Stored | null;
    if (s && s.day === todayBR() && Array.isArray(s.ufs)) return s;
  } catch {
    /* sem localStorage ou valor quebrado: trata como nada avaliado */
  }
  return { day: todayBR(), ufs: [] };
}

export function reviewedToday(uf: UF): boolean {
  return read().ufs.includes(uf);
}

export function markReviewed(uf: UF) {
  const s = read();
  if (s.ufs.includes(uf)) return;
  try {
    localStorage.setItem(KEY, JSON.stringify({ day: s.day, ufs: [...s.ufs, uf] }));
  } catch {
    return;
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb); // outras abas
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

/** true se este navegador já avaliou `uf` hoje. */
export function useReviewedToday(uf: UF): boolean {
  return useSyncExternalStore(
    subscribe,
    () => reviewedToday(uf),
    () => false,
  );
}

/** Erro de quem tenta avaliar de novo o mesmo estado no mesmo dia. */
export class AlreadyReviewedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AlreadyReviewedError";
  }
}

export const alreadyReviewedMessage = (name: string) =>
  `Você já avaliou ${name} hoje. Dá para avaliar de novo amanhã, ou escolha outro estado.`;
