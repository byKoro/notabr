import { beforeEach, describe, expect, it, vi } from "vitest";
import { deviceId, markReviewed, reviewedToday, todayBR } from "./daily-limit";

function fakeStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

describe("todayBR", () => {
  it("usa o dia de Brasília, não o UTC", () => {
    // 01:30 UTC do dia 20 ainda é 22:30 do dia 19 em Brasília
    expect(todayBR(new Date("2026-12-20T01:30:00Z"))).toBe("2026-12-19");
    expect(todayBR(new Date("2026-12-20T03:30:00Z"))).toBe("2026-12-20");
  });
});

describe("estados avaliados hoje", () => {
  beforeEach(() => {
    vi.useRealTimers();
    vi.stubGlobal("localStorage", fakeStorage());
    vi.stubGlobal("window", { dispatchEvent: vi.fn() });
  });

  it("lembra o estado avaliado e avisa os componentes", () => {
    expect(reviewedToday("BA")).toBe(false);
    markReviewed("BA");
    expect(reviewedToday("BA")).toBe(true);
    expect(reviewedToday("RJ")).toBe(false);
    expect(window.dispatchEvent).toHaveBeenCalledTimes(1);
  });

  it("esquece no dia seguinte", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T15:00:00Z"));
    markReviewed("BA");
    vi.setSystemTime(new Date("2026-12-20T15:00:00Z"));
    expect(reviewedToday("BA")).toBe(false);
    vi.useRealTimers();
  });
});

describe("deviceId", () => {
  beforeEach(() => vi.stubGlobal("localStorage", fakeStorage()));

  it("cria um código uma vez e devolve sempre o mesmo", () => {
    const id = deviceId();
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(deviceId()).toBe(id);
  });
});
