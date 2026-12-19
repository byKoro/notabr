import { z } from "zod";
import { UFS, type UF } from "./states";

export type Review = {
  id: string;
  target_state: UF;
  origin_state: UF;
  rating: number;
  comment: string;
  created_at: string; // ISO
};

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

export function filterByMode(reviews: Review[], mode: MapMode) {
  if (mode === "moradores") return reviews.filter(isResident);
  if (mode === "visitantes") return reviews.filter((r) => !isResident(r));
  return reviews;
}

export type StateStats = {
  avg: number | null;
  count: number;
};

export function stats(reviews: Review[]): StateStats {
  if (reviews.length === 0) return { avg: null, count: 0 };
  const sum = reviews.reduce((acc, r) => acc + r.rating, 0);
  return { avg: sum / reviews.length, count: reviews.length };
}

export function statsByState(reviews: Review[]) {
  const groups = new Map<UF, Review[]>();
  for (const r of reviews) {
    const list = groups.get(r.target_state) ?? [];
    list.push(r);
    groups.set(r.target_state, list);
  }
  const out = {} as Record<UF, StateStats>;
  for (const uf of UFS) out[uf] = stats(groups.get(uf) ?? []);
  return out;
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
