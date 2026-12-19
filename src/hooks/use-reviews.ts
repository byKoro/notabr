"use client";

import { useCallback, useEffect, useState } from "react";
import type { Review, ReviewInput } from "@/lib/reviews";
import { isUF } from "@/lib/states";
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

export function useReviews() {
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [status, setStatus] = useState<ReviewsStatus>(supabase ? "loading" : "unconfigured");

  const load = useCallback(async () => {
    if (!supabase) return;
    setStatus("loading");
    const all: Review[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase
        .from("reviews")
        .select(COLUMNS)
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
  }, []);

  useEffect(() => {
    if (!supabase) {
      setReviews([]);
      return;
    }
    load();

    // Avaliações de outras pessoas chegam ao vivo.
    const channel = supabase
      .channel("reviews-inserts")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "reviews" },
        (payload) => {
          const r = toReview(payload.new as Record<string, unknown>);
          if (r) setReviews((prev) => mergeNew(prev ?? [], r));
        },
      )
      .subscribe();

    return () => {
      supabase?.removeChannel(channel);
    };
  }, [load]);

  /** Envia ao banco. Lança erro se falhar, para o formulário continuar aberto. */
  const addReview = useCallback(async (input: ReviewInput) => {
    if (!supabase) throw new Error("Banco não configurado");
    const { data, error } = await supabase
      .from("reviews")
      .insert({ ...input, comment: input.comment.trim() })
      .select(COLUMNS)
      .single();
    if (error || !data) throw new Error(error?.message ?? "Falha ao enviar");
    const r = toReview(data);
    if (r) setReviews((prev) => mergeNew(prev ?? [], r));
    return r;
  }, []);

  return {
    reviews,
    status,
    loading: reviews === null || (status === "loading" && (reviews?.length ?? 0) === 0),
    addReview,
    retry: load,
  };
}
