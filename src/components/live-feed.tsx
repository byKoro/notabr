"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { ReviewItem } from "@/components/state-panel";
import { usePagedReviews } from "@/hooks/use-reviews";
import { useMediaQuery } from "@/hooks/use-media-query";
import type { MapMode, Review } from "@/lib/reviews";
import type { UF } from "@/lib/states";
import { cn } from "@/lib/utils";

/** Pixels por segundo da rolagem automática. */
const SPEED = 18;
/** Depois que a pessoa rola com a roda ou o dedo, espera isso antes de voltar a andar. */
const IDLE_AFTER_USER = 4000;
/** Parada no fim da lista antes de voltar ao topo. */
const END_PAUSE = 2500;
/** Até quantas avaliações o feed carrega antes de recomeçar do topo. */
const MAX_ITEMS = 90;

/**
 * Comentários rolando sozinhos na lateral do mapa. Para quando o mouse está em
 * cima, quando algo dentro dele tem foco (escrevendo uma resposta) ou quando
 * há respostas abertas, e tem botão de pausar. Quem pediu menos movimento no
 * sistema vê a lista parada, com rolagem normal.
 */
export function LiveFeed({
  fresh,
  mode,
  onOpenState,
}: {
  fresh: Review[];
  mode: MapMode;
  onOpenState: (uf: UF) => void;
}) {
  const { reviews, hasMore, loading, error, loadMore, retry } = usePagedReviews(
    { resident: mode === "moradores" ? true : mode === "visitantes" ? false : undefined },
    fresh,
  );
  const reduceMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [paused, setPaused] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const hovering = useRef(false);
  const userAt = useRef(0);

  // guardados em ref para o laço de animação não reiniciar a cada página
  const more = useRef({ hasMore, loading, count: reviews.length, loadMore });
  more.current = { hasMore, loading, count: reviews.length, loadMore };

  const running = !paused && !reduceMotion && reviews.length > 0;

  useEffect(() => {
    const el = box.current;
    if (!running || !el) return;
    let pos = el.scrollTop;
    let last = performance.now();
    let endSince = 0;
    let frame = 0;

    const tick = (now: number) => {
      const dt = Math.min(now - last, 100) / 1000;
      last = now;
      const held =
        hovering.current ||
        el.contains(document.activeElement) ||
        el.querySelector('[aria-expanded="true"]') !== null ||
        now - userAt.current < IDLE_AFTER_USER;

      // a pessoa rolou (ou a lista mudou de tamanho): segue de onde está
      if (Math.abs(el.scrollTop - pos) > 2) pos = el.scrollTop;

      if (!held) {
        const max = el.scrollHeight - el.clientHeight;
        if (pos >= max - 1) {
          const m = more.current;
          if (m.hasMore && m.count < MAX_ITEMS) {
            if (!m.loading) m.loadMore();
          } else if (!endSince) {
            endSince = now;
          } else if (now - endSince > END_PAUSE) {
            endSince = 0;
            pos = 0;
            el.scrollTo({ top: 0, behavior: "smooth" });
            userAt.current = now - IDLE_AFTER_USER + 1200; // deixa a volta terminar
          }
        } else {
          endSince = 0;
          pos = Math.min(max, pos + SPEED * dt);
          el.scrollTop = pos;
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [running]);

  const markUser = () => {
    userAt.current = performance.now();
  };

  return (
    <section aria-label="Comentários" className="flex min-h-72 flex-1 flex-col">
      <div className="mb-1 flex items-center justify-between">
        <h3 className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
          <span className="relative flex size-2" aria-hidden>
            {running ? (
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-[#22c55e] opacity-60" />
            ) : null}
            <span className="relative inline-flex size-2 rounded-full bg-[#22c55e]" />
          </span>
          Comentários
        </h3>
        {!reduceMotion && reviews.length > 0 ? (
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            aria-pressed={paused}
            className="-mr-2 inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            {paused ? <Play className="size-3.5" aria-hidden /> : <Pause className="size-3.5" aria-hidden />}
            {paused ? "Rolar" : "Pausar"}
          </button>
        ) : null}
      </div>

      <div
        ref={box}
        onPointerEnter={(e) => {
          if (e.pointerType === "mouse") hovering.current = true;
        }}
        onPointerLeave={() => {
          hovering.current = false;
        }}
        onWheel={markUser}
        onTouchStart={markUser}
        onKeyDown={markUser}
        className={cn(
          "relative min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-width:thin]",
          // some suavemente nas bordas
          "[mask-image:linear-gradient(to_bottom,transparent,black_1.5rem,black_calc(100%-2.5rem),transparent)]",
        )}
      >
        {reviews.length === 0 && loading ? (
          <div className="flex flex-col gap-2 pt-3" aria-busy="true">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="h-14 animate-pulse rounded bg-secondary/60" />
            ))}
          </div>
        ) : error && reviews.length === 0 ? (
          <div className="flex items-center gap-3 py-6 text-sm text-muted-foreground">
            Não foi possível carregar.
            <button type="button" className="underline" onClick={retry}>
              Tentar de novo
            </button>
          </div>
        ) : reviews.length === 0 ? (
          <p className="py-6 text-sm text-muted-foreground">Nenhum comentário ainda.</p>
        ) : (
          <ul aria-label="Comentários recentes" className="pt-3 pb-10">
            {reviews.map((r) => (
              <ReviewItem key={r.id} review={r} onOpenState={onOpenState} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
