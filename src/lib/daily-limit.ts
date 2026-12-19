import { useSyncExternalStore } from "react";
import type { UF } from "./states";

// Uma avaliação por estado por dia (horário de Brasília). Quem manda é a função
// submit-review, que confere um hash do IP no banco; isto aqui só lembra, no
// navegador, os estados já avaliados hoje para avisar antes de a pessoa enviar.

const KEY = "notabr:avaliados";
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
