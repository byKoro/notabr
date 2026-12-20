"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, List, Map as MapIcon, MessageSquareText, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Drawer,
  DrawerContent,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { BrazilMap } from "@/components/brazil-map";
import { RankingTable } from "@/components/ranking-table";
import { ReviewFeed } from "@/components/review-feed";
import { LiveFeed } from "@/components/live-feed";
import { ReviewForm } from "@/components/review-form";
import { StateDetails, StateSummary } from "@/components/state-panel";
import { useReviews } from "@/hooks/use-reviews";
import { useMediaQuery } from "@/hooks/use-media-query";
import {
  aggStats,
  formatAvg,
  heatColor,
  nationalStats,
  statsByState,
  type MapMode,
  type ReviewInput,
  type StateStats,
} from "@/lib/reviews";
import { AlreadyReviewedError, reviewedToday } from "@/lib/daily-limit";
import { statePath } from "@/lib/site";
import { cn } from "@/lib/utils";
import { NotificationBell } from "@/components/notification-bell";
import { offerPush } from "@/components/push-offer";
import { STATES, UFS, type UF } from "@/lib/states";

const MODES: { id: MapMode; label: string }[] = [
  { id: "geral", label: "Geral" },
  { id: "moradores", label: "Moradores" },
  { id: "visitantes", label: "Visitantes" },
];

type View = "mapa" | "feed" | "ranking";

const VIEWS: { id: View; label: string; Icon: typeof MapIcon }[] = [
  { id: "mapa", label: "Mapa", Icon: MapIcon },
  { id: "feed", label: "Feed", Icon: MessageSquareText },
  { id: "ranking", label: "Ranking", Icon: List },
];

export function AppShell() {
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const { stats, fresh, loading, status, addReview, retry } = useReviews();
  const [mode, setMode] = useState<MapMode>("geral");
  const [view, setView] = useState<View>("mapa");
  const [selected, setSelected] = useState<UF | null>(null);
  const [formOpen, setFormOpen] = useState(false);

  const mapStats = useMemo(() => (stats ? statsByState(stats, mode) : null), [stats, mode]);
  const selectedAgg = stats && selected ? stats[selected] : null;

  const handleSelect = useCallback((uf: UF) => {
    setSelected((cur) => (cur === uf ? null : uf));
  }, []);

  // Ranking e feed levam ao estado no mapa
  const handleOpenState = useCallback((uf: UF) => {
    setSelected(uf);
    setView("mapa");
  }, []);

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
      setSelected(data.target_state);
      setView("mapa");
      toast.success(`Nota ${data.rating} para ${data.target_state} registrada`);
      offerPush();
    },
    [addReview],
  );

  const formTarget: UF = selected ?? "SP";

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      {/* Header enxuto */}
      <header className="shrink-0 border-b border-border">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
          <h1 className="text-base font-semibold tracking-tight">
            NotaBR<span className="hidden text-muted-foreground min-[400px]:inline"> · 27 UFs</span>
          </h1>

          <Tabs
            value={mode}
            onValueChange={(v) => setMode(v as MapMode)}
            className="order-3 w-full lg:order-2 lg:ml-auto lg:w-auto"
          >
            <TabsList aria-label="Visão do mapa" className="h-11 w-full lg:h-9 lg:w-auto">
              {MODES.map((m) => (
                <TabsTrigger key={m.id} value={m.id} className="px-3 lg:min-w-24">
                  {m.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>

          <div className="order-2 ml-auto flex items-center gap-2 lg:order-3 lg:ml-0">
            <NotificationBell />
            {isDesktop ? (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="outline"
                      size="icon-lg"
                      aria-label="Nova avaliação"
                      onClick={() => setFormOpen(true)}
                    />
                  }
                >
                  <Plus />
                </TooltipTrigger>
                <TooltipContent>Nova avaliação</TooltipContent>
              </Tooltip>
            ) : null}
            {/* mostra sempre as duas telas em que a pessoa não está */}
            {VIEWS.filter((v) => v.id !== view).map(({ id, label, Icon }) => (
              <Button
                key={id}
                variant="outline"
                className="h-11 gap-2 px-3 lg:h-9"
                onClick={() => setView(id)}
              >
                <Icon />
                {label}
              </Button>
            ))}
          </div>
        </div>
      </header>

      {status === "error" || status === "unconfigured" ? (
        <div role="status" className="shrink-0 border-b border-border bg-[#ef4444]/10">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2 text-sm">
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
        </div>
      ) : null}

      <main className="mx-auto flex min-h-0 w-full max-w-7xl flex-1">
        {view === "feed" ? (
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
            {loading || !stats ? (
              <RankingSkeleton />
            ) : (
              <ReviewFeed stats={stats} fresh={fresh} mode={mode} onOpenState={handleOpenState} />
            )}
          </div>
        ) : view === "ranking" ? (
          <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-6 lg:px-4">
            {loading || !stats ? (
              <RankingSkeleton />
            ) : (
              <RankingTable stats={stats} mode={mode} onSelect={handleOpenState} />
            )}
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[3fr_2fr]">
            <section className="min-h-0 flex-1 px-3 pt-1 lg:border-r lg:border-border lg:px-6 lg:py-4">
              <BrazilMap stats={mapStats} selected={selected} onSelect={handleSelect} />
            </section>

            {isDesktop ? (
              <aside className="flex min-h-0 flex-col overflow-y-auto px-6 py-5">
                {selected && selectedAgg ? (
                  <div className="flex flex-col gap-5">
                    <div className="flex items-start gap-2">
                      <div className="flex-1">
                        <StateSummary uf={selected} stats={aggStats(selectedAgg, mode)} />
                      </div>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Fechar"
                        onClick={() => setSelected(null)}
                      >
                        <X />
                      </Button>
                    </div>
                    {mode !== "geral" ? <ModeNote mode={mode} /> : null}
                    <Button className="h-11 w-full text-base" onClick={() => setFormOpen(true)}>
                      Avaliar {selected}
                    </Button>
                    <StatePageLink uf={selected} />
                    <StateDetails key={selected} uf={selected} agg={selectedAgg} fresh={fresh} />
                  </div>
                ) : (
                  <NationalOverview
                    byState={mapStats}
                    total={stats ? nationalStats(stats, mode) : null}
                    onSelect={setSelected}
                    feed={
                      <LiveFeed fresh={fresh} mode={mode} onOpenState={handleOpenState} />
                    }
                  />
                )}
              </aside>
            ) : null}
          </div>
        )}
      </main>

      {/* Mobile: detalhes do estado em bottom sheet */}
      {!isDesktop ? (
        <Drawer
          open={!!selected && view === "mapa" && !formOpen}
          onOpenChange={(open) => {
            if (!open && !formOpen) setSelected(null);
          }}
          showSwipeHandle
        >
          <DrawerContent className="max-h-[85dvh]">
            {selected && selectedAgg ? (
              <>
                <DrawerHeader className="text-left">
                  <DrawerTitle className="sr-only">{STATES[selected]}</DrawerTitle>
                  <StateSummary uf={selected} stats={aggStats(selectedAgg, mode)} />
                  {mode !== "geral" ? <ModeNote mode={mode} /> : null}
                  <StatePageLink uf={selected} />
                </DrawerHeader>
                <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-4">
                  <StateDetails key={selected} uf={selected} agg={selectedAgg} fresh={fresh} />
                </div>
                <DrawerFooter className="border-t border-border pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
                  <Button className="h-12 w-full text-base" onClick={() => setFormOpen(true)}>
                    Avaliar {selected}
                  </Button>
                </DrawerFooter>
              </>
            ) : null}
          </DrawerContent>
        </Drawer>
      ) : null}

      <ReviewForm
        open={formOpen}
        onOpenChange={setFormOpen}
        defaultTarget={formTarget}
        onSubmit={handleSubmit}
        isDesktop={isDesktop}
      />
    </div>
  );
}

/** Link para a página própria do estado (/estado/sp/), boa para compartilhar. */
function StatePageLink({ uf }: { uf: UF }) {
  return (
    <Link
      href={statePath(uf)}
      className={cn(buttonVariants({ variant: "outline" }), "h-11 w-full gap-2 text-sm lg:h-9")}
    >
      Página de {STATES[uf]}
      <ArrowRight />
    </Link>
  );
}

function ModeNote({ mode }: { mode: MapMode }) {
  return (
    <p className="mt-1 text-xs text-muted-foreground">
      Nota de {mode === "moradores" ? "moradores" : "visitantes"}
    </p>
  );
}

function NationalOverview({
  byState,
  total,
  onSelect,
  feed,
}: {
  byState: Record<UF, StateStats> | null;
  total: StateStats | null;
  onSelect: (uf: UF) => void;
  /** Comentários rolando embaixo de Melhores e Piores. */
  feed: React.ReactNode;
}) {
  if (!byState || !total) {
    return (
      <div className="flex flex-col gap-3" aria-busy="true">
        <div className="h-10 w-1/2 animate-pulse rounded bg-secondary" />
        <div className="h-40 animate-pulse rounded bg-secondary/60" />
      </div>
    );
  }
  const ranked = UFS.filter((uf) => byState[uf].avg !== null).sort(
    (a, b) => (byState[b].avg ?? 0) - (byState[a].avg ?? 0),
  );
  const noVotes = UFS.length - ranked.length;
  const top = ranked.slice(0, 3);
  // só mostra "Piores" quando não repete os estados de "Melhores"
  const bottom = ranked.slice(3).slice(-3).reverse();

  const Row = ({ uf }: { uf: UF }) => (
    <li>
      <button
        type="button"
        onClick={() => onSelect(uf)}
        className="flex h-11 w-full items-center gap-3 border-b border-border text-left text-sm last:border-b-0 hover:text-foreground"
      >
        <span className="w-6 font-semibold">{uf}</span>
        <span className="flex-1 truncate text-muted-foreground">{STATES[uf]}</span>
        <span className="font-semibold tabular-nums" style={{ color: heatColor(byState[uf].avg) }}>
          {formatAvg(byState[uf].avg)}
        </span>
      </button>
    </li>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-6">
      <div className="flex items-end justify-between">
        <div>
          <p className="text-xs font-medium tracking-wide text-muted-foreground">BR</p>
          <h2 className="text-xl font-semibold">Brasil</h2>
        </div>
        <div className="text-right">
          <p className="text-4xl font-bold leading-none tabular-nums">{formatAvg(total.avg)}</p>
          <p className="mt-1 text-xs text-muted-foreground tabular-nums">
            {total.count} votos · {noVotes} UFs sem nota
          </p>
        </div>
      </div>
      {ranked.length === 0 ? (
        <p className="border-t border-border pt-6 text-sm text-muted-foreground">
          Nenhuma avaliação ainda.
        </p>
      ) : (
        <>
          <section>
            <h3 className="mb-1 text-xs font-medium text-muted-foreground">Melhores</h3>
            <ul>{top.map((uf) => <Row key={uf} uf={uf} />)}</ul>
          </section>
          {bottom.length ? (
            <section>
              <h3 className="mb-1 text-xs font-medium text-muted-foreground">Piores</h3>
              <ul>{bottom.map((uf) => <Row key={uf} uf={uf} />)}</ul>
            </section>
          ) : null}
          {feed}
        </>
      )}
    </div>
  );
}

function RankingSkeleton() {
  return (
    <div className="flex flex-col gap-2 pt-4" aria-busy="true">
      {Array.from({ length: 10 }, (_, i) => (
        <div key={i} className="h-10 animate-pulse rounded bg-secondary/60" />
      ))}
    </div>
  );
}
