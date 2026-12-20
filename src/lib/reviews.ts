import { z } from "zod";
import { UFS, type UF } from "./states";

export type Review = {
  id: string;
  target_state: UF;
  origin_state: UF;
  rating: number;
  comment: string;
  created_at: string; // ISO
  /** Reações 👍 e 👎 e quantas respostas a avaliação tem. */
  up_count: number;
  down_count: number;
  reply_count: number;
};

/** Resposta de alguém a uma avaliação. */
export type Reply = {
  id: string;
  review_id: string;
  /** Estado de quem respondeu; nulo nas respostas antigas. */
  origin_state: UF | null;
  comment: string;
  created_at: string; // ISO
};

export const replySchema = z
  .string()
  .trim()
  .min(3, "Escreva pelo menos 3 caracteres")
  .max(280, "Máximo de 280 caracteres");

export type MapMode = "geral" | "moradores" | "visitantes";

export const MAX_COMMENT = 280;

const ufEnum = z.enum(UFS as [UF, ...UF[]]);

export const reviewSchema = z.object({
  target_state: ufEnum,
  origin_state: ufEnum,
  rating: z.number().int().min(1).max(10),
  comment: z
    .string()
    .trim()
    .min(3, "Escreva pelo menos 3 caracteres")
    .max(MAX_COMMENT, `Máximo de ${MAX_COMMENT} caracteres`),
});

export type ReviewInput = z.infer<typeof reviewSchema>;

export const isResident = (r: Review) => r.origin_state === r.target_state;

export type StateStats = {
  avg: number | null;
  count: number;
};

/**
 * Totais de um estado, como vêm da view state_stats do banco: votos e soma das
 * notas de moradores e de visitantes, e quantos votos cada nota (1–10) recebeu.
 */
export type StateAgg = {
  res_count: number;
  res_sum: number;
  vis_count: number;
  vis_sum: number;
  dist: number[]; // dist[0] = votos com nota 1 … dist[9] = nota 10
};

export type StatsMap = Record<UF, StateAgg>;

export const emptyAgg = (): StateAgg => ({
  res_count: 0,
  res_sum: 0,
  vis_count: 0,
  vis_sum: 0,
  dist: Array<number>(10).fill(0),
});

const avgOf = (sum: number, count: number): StateStats => ({
  avg: count === 0 ? null : sum / count,
  count,
});

/** Média e votos de um estado no recorte escolhido. */
export function aggStats(a: StateAgg, mode: MapMode): StateStats {
  if (mode === "moradores") return avgOf(a.res_sum, a.res_count);
  if (mode === "visitantes") return avgOf(a.vis_sum, a.vis_count);
  return avgOf(a.res_sum + a.vis_sum, a.res_count + a.vis_count);
}

export function statsByState(map: StatsMap, mode: MapMode) {
  const out = {} as Record<UF, StateStats>;
  for (const uf of UFS) out[uf] = aggStats(map[uf], mode);
  return out;
}

/** Brasil inteiro: soma dos 27 estados (não é a média das médias). */
export function nationalStats(map: StatsMap, mode: MapMode): StateStats {
  const total = emptyAgg();
  for (const uf of UFS) {
    const a = map[uf];
    total.res_count += a.res_count;
    total.res_sum += a.res_sum;
    total.vis_count += a.vis_count;
    total.vis_sum += a.vis_sum;
  }
  return aggStats(total, mode);
}

/** Soma uma avaliação nova aos totais (usado no tempo real e no envio). */
export function addToStats(map: StatsMap, r: Review): StatsMap {
  const a = map[r.target_state];
  const resident = isResident(r);
  const dist = [...a.dist];
  dist[r.rating - 1]++;
  return {
    ...map,
    [r.target_state]: {
      res_count: a.res_count + (resident ? 1 : 0),
      res_sum: a.res_sum + (resident ? r.rating : 0),
      vis_count: a.vis_count + (resident ? 0 : 1),
      vis_sum: a.vis_sum + (resident ? 0 : r.rating),
      dist,
    },
  };
}

/** Escala de calor da spec. */
export function heatColor(avg: number | null): string {
  if (avg === null) return "#27272a";
  if (avg < 5) return "#ef4444";
  if (avg < 7) return "#f59e0b";
  if (avg < 8.5) return "#10b981";
  return "#22c55e";
}

export const formatAvg = (avg: number | null) =>
  avg === null ? "—" : avg.toFixed(1).replace(".", ",");

export function relativeTime(iso: string, now = Date.now()) {
  const diff = Math.max(0, now - new Date(iso).getTime());
  const min = Math.floor(diff / 60_000);
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h}h`;
  const d = Math.floor(h / 24);
  if (d < 30) return `há ${d}d`;
  const m = Math.floor(d / 30);
  if (m < 12) return `há ${m} ${m === 1 ? "mês" : "meses"}`;
  return `há ${Math.floor(m / 12)}a`;
}
