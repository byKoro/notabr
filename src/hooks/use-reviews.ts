"use client";

import { useCallback, useEffect, useState } from "react";
import type { Review, ReviewInput } from "@/lib/reviews";
import { isUF, type UF } from "@/lib/states";
import { supabase } from "@/lib/supabase";

const COLUMNS = "id, target_state, origin_state, rating, comment, created_at";
// O Supabase devolve no máximo 1000 linhas por consulta: paginamos até acabar.
const PAGE = 1000;

function toReview(row: Record<string, unknown>): Review | null {
  if (!isUF(row.target_state) || !isUF(row.origin_state)) return null;
  if (typeof row.rating !== "number" || typeof row.comment !== "string") return null;
  return {
    id: String(row.id),
    target_state: row.target_state,
    origin_state: row.origin_state,
    rating: row.rating,
    comment: row.comment,
    created_at: String(row.created_at),
  };
}

function mergeNew(list: Review[], incoming: Review) {
  return list.some((r) => r.id === incoming.id) ? list : [incoming, ...list];
}

export type ReviewsStatus = "loading" | "ready" | "error" | "unconfigured";

/** Sem `uf`, carrega todas as avaliações; com `uf`, só as daquele estado. */
export function useReviews(uf?: UF) {
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [status, setStatus] = useState<ReviewsStatus>(supabase ? "loading" : "unconfigured");

  const load = useCallback(async () => {
    if (!supabase) return;
    setStatus("loading");
    const all: Review[] = [];
    for (let from = 0; ; from += PAGE) {
      let query = supabase.from("reviews").select(COLUMNS);
      if (uf) query = query.eq("target_state", uf);
      const { data, error } = await query
        .order("created_at", { ascending: false })
        .range(from, from + PAGE - 1);
      if (error) {
        setStatus("error");
        setReviews((prev) => prev ?? []);
        return;
      }
      for (const row of data ?? []) {
        const r = toReview(row);
        if (r) all.push(r);
      }
      if (!data || data.length < PAGE) break;
    }
    setReviews(all);
    setStatus("ready");
  }, [uf]);

  useEffect(() => {
    if (!supabase) {
      setReviews([]);
      return;
    }
    load();

    // Avaliações de outras pessoas chegam ao vivo.
    const channel = supabase
      .channel(uf ? `reviews-inserts-${uf}` : "reviews-inserts")
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "reviews",
          ...(uf ? { filter: `target_state=eq.${uf}` } : {}),
        },
        (payload) => {
          const r = toReview(payload.new as Record<string, unknown>);
          if (r && (!uf || r.target_state === uf)) setReviews((prev) => mergeNew(prev ?? [], r));
        },
      )
      .subscribe();

    return () => {
      supabase?.removeChannel(channel);
    };
  }, [load, uf]);

  /**
   * Envia a avaliação. Com verificação ligada, passa pela função submit-review,
   * que confere o "não sou um robô" no servidor antes de gravar.
   * Lança erro se falhar, para o formulário continuar aberto.
   */
  const addReview = useCallback(async (input: ReviewInput, token: string | null) => {
    if (!supabase) throw new Error("Banco não configurado");
    const payload = { ...input, comment: input.comment.trim() };

    let row: Record<string, unknown> | null = null;
    if (token) {
      const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/submit-review`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
        },
        body: JSON.stringify({ ...payload, token }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error ?? "Falha ao enviar");
      row = body;
    } else {
      const { data, error } = await supabase.from("reviews").insert(payload).select(COLUMNS).single();
      if (error || !data) throw new Error(error?.message ?? "Falha ao enviar");
      row = data;
    }
    const r = row ? toReview(row) : null;
    if (r && (!uf || r.target_state === uf)) setReviews((prev) => mergeNew(prev ?? [], r));
    return r;
  }, [uf]);

  return {
    reviews,
    status,
    loading: reviews === null || (status === "loading" && (reviews?.length ?? 0) === 0),
    addReview,
    retry: load,
  };
}
