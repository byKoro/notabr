import { describe, expect, it } from "vitest";
import {
  filterByMode,
  formatAvg,
  heatColor,
  isResident,
  relativeTime,
  reviewSchema,
  stats,
  statsByState,
  type Review,
} from "./reviews";
import { UFS } from "./states";

let seq = 0;
const review = (target: Review["target_state"], origin: Review["origin_state"], rating: number): Review => ({
  id: String(++seq),
  target_state: target,
  origin_state: origin,
  rating,
  comment: "ok ok",
  created_at: "2026-01-01T00:00:00Z",
});

describe("reviewSchema", () => {
  const valid = { target_state: "BA", origin_state: "SP", rating: 8, comment: "Muito bom" };

  it("aceita uma avaliação válida e apara o comentário", () => {
    const out = reviewSchema.parse({ ...valid, comment: "  Muito bom  " });
    expect(out.comment).toBe("Muito bom");
  });

  it.each([
    ["UF inexistente", { target_state: "XX" }],
    ["nota 0", { rating: 0 }],
    ["nota 11", { rating: 11 }],
    ["nota não inteira", { rating: 7.5 }],
    ["comentário curto depois de aparar", { comment: "  ab  " }],
    ["comentário com 281 caracteres", { comment: "a".repeat(281) }],
  ])("recusa %s", (_, patch) => {
    expect(reviewSchema.safeParse({ ...valid, ...patch }).success).toBe(false);
  });

  it("aceita os limites: notas 1 e 10, comentário de 3 e de 280 caracteres", () => {
    for (const patch of [{ rating: 1 }, { rating: 10 }, { comment: "abc" }, { comment: "a".repeat(280) }]) {
      expect(reviewSchema.safeParse({ ...valid, ...patch }).success).toBe(true);
    }
  });
});

describe("moradores e visitantes", () => {
  const morador = review("BA", "BA", 9);
  const visitante = review("BA", "SP", 5);
  const all = [morador, visitante];

  it("isResident compara origem e destino", () => {
    expect(isResident(morador)).toBe(true);
    expect(isResident(visitante)).toBe(false);
  });

  it("filterByMode separa cada grupo", () => {
    expect(filterByMode(all, "geral")).toEqual(all);
    expect(filterByMode(all, "moradores")).toEqual([morador]);
    expect(filterByMode(all, "visitantes")).toEqual([visitante]);
  });
});

describe("stats", () => {
  it("sem avaliações não tem média", () => {
    expect(stats([])).toEqual({ avg: null, count: 0 });
  });

  it("calcula média e contagem", () => {
    expect(stats([review("BA", "SP", 6), review("BA", "SP", 9)])).toEqual({ avg: 7.5, count: 2 });
  });

  it("statsByState agrupa por destino e cobre os 27 estados", () => {
    const out = statsByState([review("BA", "SP", 10), review("BA", "RJ", 6), review("SP", "SP", 3)]);
    expect(Object.keys(out)).toHaveLength(27);
    expect(Object.keys(out).sort()).toEqual([...UFS].sort());
    expect(out.BA).toEqual({ avg: 8, count: 2 });
    expect(out.SP).toEqual({ avg: 3, count: 1 });
    expect(out.AC).toEqual({ avg: null, count: 0 });
  });
});

describe("heatColor", () => {
  it.each([
    [null, "#27272a"],
    [1, "#ef4444"],
    [4.99, "#ef4444"],
    [5, "#f59e0b"],
    [6.99, "#f59e0b"],
    [7, "#10b981"],
    [8.49, "#10b981"],
    [8.5, "#22c55e"],
    [10, "#22c55e"],
  ])("média %s → %s", (avg, color) => {
    expect(heatColor(avg)).toBe(color);
  });
});

describe("formatAvg", () => {
  it("usa vírgula e uma casa decimal", () => {
    expect(formatAvg(7.25)).toBe("7,3");
    expect(formatAvg(10)).toBe("10,0");
    expect(formatAvg(null)).toBe("—");
  });
});

describe("relativeTime", () => {
  const now = Date.parse("2026-12-19T12:00:00Z");
  const ago = (ms: number) => new Date(now - ms).toISOString();
  const MIN = 60_000;
  const H = 60 * MIN;
  const D = 24 * H;

  it.each([
    [0, "agora"],
    [30_000, "agora"],
    [5 * MIN, "há 5 min"],
    [59 * MIN, "há 59 min"],
    [3 * H, "há 3h"],
    [2 * D, "há 2d"],
    [30 * D, "há 1 mês"],
    [90 * D, "há 3 meses"],
    [400 * D, "há 1a"],
  ])("%d ms atrás → %s", (ms, text) => {
    expect(relativeTime(ago(ms), now)).toBe(text);
  });

  it("data no futuro conta como agora", () => {
    expect(relativeTime(ago(-5 * MIN), now)).toBe("agora");
  });
});
