"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { ReviewForm } from "@/components/review-form";
import { StateDetails, StateSummary } from "@/components/state-panel";
import { useReviews } from "@/hooks/use-reviews";
import { useMediaQuery } from "@/hooks/use-media-query";
import { aggStats, type ReviewInput } from "@/lib/reviews";
import { AlreadyReviewedError, reviewedToday } from "@/lib/daily-limit";
import { statePath } from "@/lib/site";
import { STATES, UFS, type UF } from "@/lib/states";
import { cn } from "@/lib/utils";
import { NotificationBell } from "@/components/notification-bell";
import { offerPush } from "@/components/push-offer";

export function StatePage({ uf }: { uf: UF }) {
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  // Médias vêm da view state_stats (27 linhas); as resenhas, paginadas, em StateDetails.
  const { stats, fresh, loading, status, addReview, retry } = useReviews();
  const agg = stats?.[uf] ?? null;
  const [formOpen, setFormOpen] = useState(false);
  const name = STATES[uf];

  const handleSubmit = useCallback(
    async (data: ReviewInput, token: string | null) => {
      try {
        await addReview(data, token);
      } catch (e) {
        // Já avaliou esse estado hoje: o formulário continua aberto e mostra o
        // aviso. O toast só aparece se o navegador não conseguiu guardar a marca.
        if (e instanceof AlreadyReviewedError) {
          if (!reviewedToday(data.target_state)) toast.warning(e.message);
          return;
        }
        toast.error(
          e instanceof Error && /robô|Verificação/.test(e.message)
            ? e.message
            : "Não foi possível enviar. Tente de novo.",
        );
        return;
      }
      setFormOpen(false);
      toast.success(
        data.target_state === uf
          ? `Nota ${data.rating} para ${uf} registrada`
          : `Nota ${data.rating} para ${data.target_state} registrada. Veja no mapa.`,
      );
      offerPush();
    },
    [addReview, uf],
  );

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="shrink-0 border-b border-border">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3">
          <Link
            href="/"
            className={cn(buttonVariants({ variant: "ghost" }), "-ml-2 h-11 gap-2 px-2 lg:h-9")}
          >
            <ArrowLeft />
            <span className="text-base font-semibold tracking-tight">NotaBR</span>
          </Link>
          <NotificationBell className="ml-auto" />
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-6 pb-[max(2rem,env(safe-area-inset-bottom))]">
        <div className="flex flex-col gap-2">
          {loading || !agg ? (
            <div className="flex items-end justify-between gap-4" aria-busy="true">
              <div>
                <p className="text-xs font-medium tracking-wide text-muted-foreground">{uf}</p>
                <h1 className="text-xl font-semibold leading-tight">{name}</h1>
              </div>
              <div className="h-10 w-16 animate-pulse rounded bg-secondary" />
            </div>
          ) : (
            <StateSummary uf={uf} stats={aggStats(agg, "geral")} as="h1" />
          )}
          <p className="text-sm text-muted-foreground">
            Nota média de 1 a 10 dada por moradores e visitantes de {name}, com as resenhas de quem
            mora ou já passou por lá.
          </p>
        </div>

        {status === "error" || status === "unconfigured" ? (
          <div
            role="status"
            className="flex items-center justify-between gap-3 rounded-lg bg-[#ef4444]/10 px-3 py-2 text-sm"
          >
            <span>
              {status === "unconfigured"
                ? "Banco de dados não configurado"
                : "Não foi possível carregar as avaliações"}
            </span>
            {status === "error" ? (
              <Button variant="outline" className="h-9" onClick={() => retry()}>
                Tentar de novo
              </Button>
            ) : null}
          </div>
        ) : null}

        <Button className="h-12 w-full text-base lg:h-11" onClick={() => setFormOpen(true)}>
          Avaliar {uf}
        </Button>

        {loading || !agg ? (
          <div className="flex flex-col gap-2" aria-busy="true">
            {Array.from({ length: 5 }, (_, i) => (
              <div key={i} className="h-14 animate-pulse rounded bg-secondary/60" />
            ))}
          </div>
        ) : (
          <StateDetails uf={uf} agg={agg} fresh={fresh} />
        )}

        <nav aria-label="Outros estados" className="mt-4 border-t border-border pt-6">
          <h2 className="mb-3 text-xs font-medium text-muted-foreground">Outros estados</h2>
          <ul className="grid grid-cols-2 gap-x-4 sm:grid-cols-3">
            {UFS.filter((o) => o !== uf).map((o) => (
              <li key={o}>
                <Link
                  href={statePath(o)}
                  className="flex h-10 items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
                >
                  <span className="w-6 font-semibold text-foreground">{o}</span>
                  <span className="truncate">{STATES[o]}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </main>

      <ReviewForm
        open={formOpen}
        onOpenChange={setFormOpen}
        defaultTarget={uf}
        onSubmit={handleSubmit}
        isDesktop={isDesktop}
      />
    </div>
  );
}
