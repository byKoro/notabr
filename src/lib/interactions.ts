import { useSyncExternalStore } from "react";
import type { Reply } from "./reviews";
import { isUF, type UF } from "./states";
import { deviceId } from "./daily-limit";
import { supabase } from "./supabase";

// Respostas e reações 👍/👎 nas avaliações. As duas vão pela função
// submit-review (o navegador não grava direto no banco). A reação de cada
// aparelho fica lembrada no navegador para o ícone aparecer marcado; o banco
// guarda um voto por aparelho e por avaliação.

/** 1 = 👍, -1 = 👎, 0 = sem reação. */
export type Vote = 1 | -1 | 0;
export type Counts = { up: number; down: number };

/** Contagens depois de trocar a reação deste aparelho de `prev` para `next`. */
export function applyVote(c: Counts, prev: Vote, next: Vote): Counts {
  return {
    up: Math.max(0, c.up - (prev === 1 ? 1 : 0) + (next === 1 ? 1 : 0)),
    down: Math.max(0, c.down - (prev === -1 ? 1 : 0) + (next === -1 ? 1 : 0)),
  };
}

/** Clicar no mesmo ícone de novo tira a reação; no outro, troca. */
export const toggleVote = (prev: Vote, clicked: 1 | -1): Vote => (prev === clicked ? 0 : clicked);

const KEY = "notabr:reacoes";
const EVENT = "notabr:reacoes";

function readVotes(): Record<string, Vote> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

export function myVote(reviewId: string): Vote {
  const v = readVotes()[reviewId];
  return v === 1 || v === -1 ? v : 0;
}

export function rememberVote(reviewId: string, vote: Vote) {
  const all = readVotes();
  if (vote === 0) delete all[reviewId];
  else all[reviewId] = vote;
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    return;
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

/** Reação deste aparelho a uma avaliação. */
export function useMyVote(reviewId: string): Vote {
  return useSyncExternalStore(
    subscribe,
    () => myVote(reviewId),
    () => 0,
  );
}

export async function callFunction(body: Record<string, unknown>) {
  if (!supabase) throw new Error("Banco não configurado");
  const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/submit-review`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error ?? "Falha ao enviar");
  return data as Record<string, unknown>;
}

/** Marca a reação no servidor e devolve as contagens que o banco tem agora. */
export async function sendVote(reviewId: string, vote: Vote): Promise<Counts> {
  const device = deviceId();
  if (!device) throw new Error("Seu navegador bloqueou o armazenamento local");
  const data = await callFunction({ action: "react", review_id: reviewId, value: vote, device });
  return { up: Number(data.up_count) || 0, down: Number(data.down_count) || 0 };
}

function toReply(row: Record<string, unknown>): Reply | null {
  if (typeof row.comment !== "string" || !row.id) return null;
  return {
    id: String(row.id),
    review_id: String(row.review_id),
    origin_state: isUF(row.origin_state) ? row.origin_state : null,
    comment: row.comment,
    created_at: String(row.created_at),
  };
}

export async function sendReply(
  reviewId: string,
  origin: UF,
  comment: string,
  token: string | null,
) {
  const row = await callFunction({
    action: "reply",
    review_id: reviewId,
    origin_state: origin,
    comment: comment.trim(),
    token: token ?? "",
    // para avisar quem respondeu quando a conversa continuar
    device: deviceId(),
  });
  const r = toReply(row);
  if (!r) throw new Error("Falha ao enviar");
  return r;
}

/** Respostas de uma avaliação, das mais antigas para as mais novas. */
export async function fetchReplies(reviewId: string): Promise<Reply[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("review_replies")
    .select("id, review_id, origin_state, comment, created_at")
    .eq("review_id", reviewId)
    .order("created_at", { ascending: true })
    .limit(200);
  if (error) throw new Error("Não foi possível carregar as respostas");
  return (data ?? []).map(toReply).filter((r): r is Reply => r !== null);
}

const ORIGIN_KEY = "notabr:origem";

/** Último estado que a pessoa disse ser o dela, para não perguntar toda vez. */
export function savedOrigin(): UF | "" {
  try {
    const v = localStorage.getItem(ORIGIN_KEY);
    return isUF(v) ? v : "";
  } catch {
    return "";
  }
}

export function saveOrigin(uf: UF) {
  try {
    localStorage.setItem(ORIGIN_KEY, uf);
  } catch {
    /* sem localStorage: só não lembra */
  }
}
