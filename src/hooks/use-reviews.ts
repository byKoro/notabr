"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  addToStats,
  emptyAgg,
  isResident,
  type Review,
  type ReviewInput,
  type StateAgg,
  type StatsMap,
} from "@/lib/reviews";
import { UFS, isUF, type UF } from "@/lib/states";
import { supabase } from "@/lib/supabase";
import { AlreadyReviewedError, deviceId, markReviewed } from "@/lib/daily-limit";

const COLUMNS =
  "id, target_state, origin_state, rating, comment, created_at, up_count, down_count, reply_count";
/** Resenhas por página no feed e no painel do estado. */
export const FEED_PAGE = 30;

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
    up_count: Number(row.up_count) || 0,
    down_count: Number(row.down_count) || 0,
    reply_count: Number(row.reply_count) || 0,
  };
}

function toStatsMap(rows: Record<string, unknown>[]): StatsMap {
  const map = {} as StatsMap;
  for (const uf of UFS) map[uf] = emptyAgg();
  for (const row of rows) {
    if (!isUF(row.target_state)) continue;
    const dist = Array.isArray(row.dist) ? row.dist.map(Number) : [];
    const agg: StateAgg = {
      res_count: Number(row.res_count) || 0,
      res_sum: Number(row.res_sum) || 0,
      vis_count: Number(row.vis_count) || 0,
      vis_sum: Number(row.vis_sum) || 0,
      dist: dist.length === 10 ? dist : emptyAgg().dist,
    };
    map[row.target_state] = agg;
  }
  return map;
}

/** Uma avaliação pelo id (para abrir a conversa a partir de um aviso). */
export async function fetchReview(id: string): Promise<Review | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.from("reviews").select(COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error("Não foi possível carregar a avaliação");
  return data ? toReview(data) : null;
}

/** Mais recentes primeiro; id desempata avaliações do mesmo instante. */
function newestFirst(a: Review, b: Review) {
  const d = new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  return d || b.id.localeCompare(a.id);
}

export type ReviewsStatus = "loading" | "ready" | "error" | "unconfigured";

/**
 * Médias por estado (view state_stats, 27 linhas) e as avaliações que
 * chegaram enquanto o site está aberto. As resenhas em si vêm paginadas por
 * usePagedReviews.
 */
export function useReviews() {
  const [stats, setStats] = useState<StatsMap | null>(null);
  const [fresh, setFresh] = useState<Review[]>([]);
  const [status, setStatus] = useState<ReviewsStatus>(supabase ? "loading" : "unconfigured");
  // ids já somados às médias, para não contar duas vezes o próprio envio
  // (que volta também pelo tempo real)
  const seen = useRef(new Set<string>());

  const load = useCallback(async () => {
    if (!supabase) return;
    setStatus("loading");
    const { data, error } = await supabase.from("state_stats").select("*");
    if (error) {
      setStatus("error");
      setStats((prev) => prev ?? toStatsMap([]));
      return;
    }
    setStats(toStatsMap(data ?? []));
    setStatus("ready");
  }, []);

  const receive = useCallback((r: Review) => {
    if (seen.current.has(r.id)) return;
    seen.current.add(r.id);
    setStats((prev) => (prev ? addToStats(prev, r) : prev));
    setFresh((prev) => (prev.some((x) => x.id === r.id) ? prev : [r, ...prev]));
  }, []);

  useEffect(() => {
    if (!supabase) {
      setStats(toStatsMap([]));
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
          if (r) receive(r);
        },
      )
      .subscribe();

    return () => {
      supabase?.removeChannel(channel);
    };
  }, [load, receive]);

  /**
   * Envia a avaliação pela função submit-review, que confere o "não sou um robô"
   * no servidor antes de gravar. O navegador não grava direto na tabela: o banco
   * só libera leitura (supabase/schema.sql).
   * Lança erro se falhar, para o formulário continuar aberto.
   */
  const addReview = useCallback(
    async (input: ReviewInput, token: string | null) => {
      if (!supabase) throw new Error("Banco não configurado");
      const payload = { ...input, comment: input.comment.trim() };

      const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/submit-review`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
        },
        body: JSON.stringify({ ...payload, token: token ?? "", device: deviceId() }),
      });
      const row = await res.json().catch(() => ({}));
      if (res.status === 429 && row?.code === "ja_avaliou_hoje") {
        markReviewed(input.target_state);
        throw new AlreadyReviewedError(row.error);
      }
      if (!res.ok) throw new Error(row?.error ?? "Falha ao enviar");
      markReviewed(input.target_state);
      const r = toReview(row);
      if (r) receive(r);
      return r;
    },
    [receive],
  );

  return {
    stats,
    fresh,
    status,
    loading: stats === null,
    addReview,
    retry: load,
  };
}

export type ReviewFilter = {
  target?: UF;
  /** true: só moradores; false: só visitantes; vazio: todos. */
  resident?: boolean;
  /** Só dos últimos 7 dias. */
  recent?: boolean;
};

const WEEK = 7 * 24 * 3_600_000;

function matches(r: Review, f: ReviewFilter, since: number | null) {
  if (f.target && r.target_state !== f.target) return false;
  if (f.resident !== undefined && isResident(r) !== f.resident) return false;
  if (since !== null && new Date(r.created_at).getTime() < since) return false;
  return true;
}

/**
 * Resenhas em páginas de FEED_PAGE, mais recentes primeiro, já filtradas no
 * banco. Usa cursor (created_at, id) em vez de offset, para que avaliações
 * novas no topo não façam a próxima página repetir itens. As que chegam ao
 * vivo (fresh) entram no topo se passarem no filtro.
 */
export function usePagedReviews(filter: ReviewFilter, fresh: Review[]) {
  const { target, resident, recent } = filter;
  const [pages, setPages] = useState<Review[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [since, setSince] = useState<number | null>(null);
  const request = useRef(0);

  const fetchPage = useCallback(
    async (after: Review | null, sinceMs: number | null) => {
      if (!supabase) {
        setLoading(false);
        return;
      }
      const id = ++request.current;
      setLoading(true);
      setError(false);

      let q = supabase.from("reviews").select(COLUMNS);
      if (target) q = q.eq("target_state", target);
      if (resident !== undefined) q = q.eq("is_resident", resident);
      if (sinceMs !== null) q = q.gte("created_at", new Date(sinceMs).toISOString());
      if (after) {
        const c = `"${after.created_at}"`;
        q = q.or(`created_at.lt.${c},and(created_at.eq.${c},id.lt.${after.id})`);
      }
      // uma a mais só para saber se existe próxima página
      const { data, error } = await q
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(FEED_PAGE + 1);

      if (id !== request.current) return; // filtro mudou no meio do caminho
      setLoading(false);
      if (error) {
        setError(true);
        return;
      }
      const rows = (data ?? []).map(toReview).filter((r): r is Review => r !== null);
      setHasMore(rows.length > FEED_PAGE);
      const page = rows.slice(0, FEED_PAGE);
      setPages((prev) => (after ? [...prev, ...page] : page));
    },
    [target, resident],
  );

  // filtro novo: recomeça da primeira página
  useEffect(() => {
    const sinceMs = recent ? Date.now() - WEEK : null;
    setSince(sinceMs);
    setPages([]);
    setHasMore(false);
    fetchPage(null, sinceMs);
  }, [fetchPage, recent]);

  const list = useMemo(() => {
    const extra = fresh.filter(
      (r) => matches(r, { target, resident }, since) && !pages.some((p) => p.id === r.id),
    );
    return extra.length ? [...extra, ...pages].sort(newestFirst) : pages;
  }, [fresh, pages, target, resident, since]);

  const loadMore = useCallback(() => {
    if (loading) return;
    fetchPage(pages[pages.length - 1] ?? null, since);
  }, [fetchPage, loading, pages, since]);

  const retry = useCallback(() => {
    fetchPage(pages[pages.length - 1] ?? null, since);
  }, [fetchPage, pages, since]);

  return { reviews: list, hasMore, loading, error, loadMore, retry };
}
