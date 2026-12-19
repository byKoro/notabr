"use client";

import { memo, useEffect, useMemo, useState } from "react";
import {
  ComposableMap,
  Geographies,
  Geography,
  ZoomableGroup,
  useMapContext,
  useZoomPanContext,
} from "react-simple-maps";
import { geoContains, geoPath } from "d3-geo";
import { Minus, Plus, RotateCcw } from "lucide-react";
import { feature } from "topojson-client";
import type { Topology, GeometryCollection } from "topojson-specification";
import type { Feature, Geometry } from "geojson";
import { STATES, isUF, type UF } from "@/lib/states";
import { formatAvg, heatColor, type StateStats } from "@/lib/reviews";
import { cn } from "@/lib/utils";
import { useMediaQuery } from "@/hooks/use-media-query";

type Props = {
  stats: Record<UF, StateStats> | null;
  selected: UF | null;
  onSelect: (uf: UF) => void;
  className?: string;
};

type StateFeature = Feature<Geometry, { sigla: string; name: string }>;

const CENTER: [number, number] = [-53.5, -15];
const MIN_ZOOM = 1;
const MAX_ZOOM = 8;
const STEP = 1.6;

const LEGEND = [
  { color: "#ef4444", label: "1–4,9" },
  { color: "#f59e0b", label: "5–6,9" },
  { color: "#10b981", label: "7–8,4" },
  { color: "#22c55e", label: "8,5–10" },
  { color: "#27272a", label: "Sem votos" },
];

function useBrazilFeatures() {
  const [features, setFeatures] = useState<StateFeature[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let alive = true;
    fetch(`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/br-states.json`)
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json() as Promise<Topology>;
      })
      .then((topo) => {
        const key = Object.keys(topo.objects)[0];
        const fc = feature(topo, topo.objects[key] as GeometryCollection) as unknown as {
          features: StateFeature[];
        };
        if (alive) setFeatures(fc.features);
      })
      .catch(() => alive && setError(true));
    return () => {
      alive = false;
    };
  }, []);
  return { features, error };
}

function BrazilMapImpl({ stats, selected, onSelect, className }: Props) {
  const { features, error } = useBrazilFeatures();
  const [hovered, setHovered] = useState<UF | null>(null);
  const compact = !useMediaQuery("(min-width: 1024px)");
  const [view, setView] = useState<{ center: [number, number]; zoom: number }>({
    center: CENTER,
    zoom: 1,
  });
  const zoomBy = (f: number) =>
    setView((v) => ({ ...v, zoom: Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.zoom * f)) }));
  const loading = !features || !stats;

  const readout = hovered ?? selected;
  const readoutStats = readout && stats ? stats[readout] : null;

  // estado selecionado é desenhado por último para a borda não ficar por baixo
  const ordered = useMemo(() => {
    if (!features) return [];
    if (!selected) return features;
    return [...features].sort(
      (a, b) =>
        Number(a.properties.sigla === selected) - Number(b.properties.sigla === selected),
    );
  }, [features, selected]);

  return (
    <div className={cn("relative flex h-full min-h-0 flex-col", className)}>
      <div className="flex h-11 shrink-0 items-baseline justify-between gap-2 px-1">
        {readout ? (
          <>
            <span className="truncate text-sm text-muted-foreground">
              <span className="font-semibold text-foreground">{readout}</span> · {STATES[readout]}
            </span>
            <span className="text-sm tabular-nums text-muted-foreground">
              <span className="font-semibold text-foreground">{formatAvg(readoutStats?.avg ?? null)}</span>
              {" · "}
              {readoutStats?.count ?? 0} {readoutStats?.count === 1 ? "voto" : "votos"}
            </span>
          </>
        ) : (
          <span className="text-sm text-muted-foreground">27 UFs</span>
        )}
      </div>

      <div className="relative min-h-0 flex-1">
        {error ? (
          <div className="grid h-full place-items-center text-sm text-muted-foreground">
            Mapa indisponível
          </div>
        ) : loading ? (
          <div className="grid h-full place-items-center" aria-busy="true" aria-label="Carregando mapa">
            <div className="h-3/4 w-3/4 max-w-md animate-pulse rounded-[40%] bg-secondary/60" />
          </div>
        ) : (
          <ComposableMap
            projection="geoMercator"
            projectionConfig={{ center: CENTER, scale: 860 }}
            width={600}
            height={600}
            className="mx-auto h-full max-h-full w-full"
            role="group"
            aria-label="Mapa do Brasil por estado"
          >
            <ZoomableGroup
              center={view.center}
              zoom={view.zoom}
              minZoom={MIN_ZOOM}
              maxZoom={MAX_ZOOM}
              translateExtent={[
                [0, 0],
                [600, 600],
              ]}
              onMoveEnd={({ coordinates, zoom }) =>
                setView((v) => ({ center: coordinates ?? v.center, zoom: zoom ?? v.zoom }))
              }
            >
            <Geographies geography={ordered}>
              {({ geographies }) =>
                geographies.map((geo) => {
                  const sigla = (geo.properties as { sigla?: string })?.sigla;
                  if (!isUF(sigla)) return null;
                  const s = stats[sigla];
                  const isSelected = selected === sigla;
                  const dim = selected !== null && !isSelected;
                  return (
                    <Geography
                      key={geo.rsmKey}
                      geography={geo}
                      tabIndex={0}
                      role="button"
                      aria-label={`${STATES[sigla]}, nota ${formatAvg(s.avg)}, ${s.count} votos`}
                      aria-pressed={isSelected}
                      className="state-path"
                      fill={heatColor(s.avg)}
                      stroke={isSelected ? "#fafafa" : "#09090b"}
                      strokeWidth={isSelected ? 2 : 0.8}
                      vectorEffect="non-scaling-stroke"
                      style={{ opacity: dim && hovered !== sigla ? 0.7 : 1 }}
                      onMouseEnter={() => setHovered(sigla)}
                      onMouseLeave={() => setHovered(null)}
                      onFocus={() => setHovered(sigla)}
                      onBlur={() => setHovered(null)}
                      onClick={() => onSelect(sigla)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onSelect(sigla);
                        }
                      }}
                    />
                  );
                })
              }
            </Geographies>
            <StateLabels features={features} stats={stats} compact={compact} />
            </ZoomableGroup>
          </ComposableMap>
        )}

        {!loading && !error ? (
          <div className="absolute top-2 right-0 flex flex-col overflow-hidden rounded-lg border border-border bg-card">
            <button
              type="button"
              onClick={() => zoomBy(STEP)}
              disabled={view.zoom >= MAX_ZOOM}
              aria-label="Aproximar"
              className="grid size-11 place-items-center border-b border-border hover:bg-secondary disabled:opacity-40 lg:size-9"
            >
              <Plus className="size-5 lg:size-4" />
            </button>
            <button
              type="button"
              onClick={() => zoomBy(1 / STEP)}
              disabled={view.zoom <= MIN_ZOOM}
              aria-label="Afastar"
              className="grid size-11 place-items-center hover:bg-secondary disabled:opacity-40 lg:size-9"
            >
              <Minus className="size-5 lg:size-4" />
            </button>
            {view.zoom > MIN_ZOOM ? (
              <button
                type="button"
                onClick={() => setView({ center: CENTER, zoom: 1 })}
                aria-label="Ver o Brasil inteiro"
                className="grid size-11 place-items-center border-t border-border hover:bg-secondary lg:size-9"
              >
                <RotateCcw className="size-4" />
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      <ul className="flex shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-1 px-1 py-2 text-[11px] text-muted-foreground">
        {LEGEND.map((l) => (
          <li key={l.label} className="flex items-center gap-1.5 tabular-nums">
            <span className="size-2.5 rounded-sm" style={{ background: l.color }} />
            {l.label}
          </li>
        ))}
      </ul>
    </div>
  );
}

export const BrazilMap = memo(BrazilMapImpl);

/** Tamanho da nota na tela, em unidades do mapa no zoom 1 (maior no celular, onde o mapa encolhe). */
const LABEL_FONT_DESKTOP = 15;
const LABEL_FONT_MOBILE = 20;

/**
 * Nota média escrita sobre cada estado. O texto mantém o mesmo tamanho na tela
 * em qualquer zoom. Uma nota só aparece se cabe dentro do estado e não encosta
 * em outra; estados pequenos ganham a nota conforme você aproxima.
 */
function StateLabels({
  features,
  stats,
  compact,
}: {
  features: StateFeature[];
  stats: Record<UF, StateStats>;
  compact: boolean;
}) {
  const { projection } = useMapContext();
  const { k } = useZoomPanContext();

  const anchors = useMemo(() => {
    const path = geoPath(projection);
    return features
      .flatMap((f) => {
        const sigla = f.properties.sigla;
        if (!isUF(sigla)) return [];
        const [[x0, y0], [x1, y1]] = path.bounds(f);
        const [cx, cy] = path.centroid(f);
        if (!Number.isFinite(cx) || !Number.isFinite(cy)) return [];
        const [nx, ny] = NUDGE[sigla] ?? [0, 0];
        return [{ sigla, feature: f, x: cx + nx, y: cy + ny, w: x1 - x0, h: y1 - y0 }];
      })
      // estados maiores escolhem lugar primeiro
      .sort((a, b) => b.w * b.h - a.w * a.h);
  }, [features, projection]);

  // recalcula as posições em degraus de zoom (e não a cada quadro do gesto)
  const kStep = Math.round(k * 4) / 4;
  const font = (compact ? LABEL_FONT_MOBILE : LABEL_FONT_DESKTOP) / kStep;

  const labels = useMemo(() => {
    const halfW = font * 0.85; // metade da largura de "8,5", com folga
    const halfH = font * 0.55;

    // cabe se o centro e os quatro cantos ficam dentro do contorno do estado
    const fits = (feature: StateFeature, x: number, y: number) =>
      [
        [x, y],
        [x - halfW, y - halfH],
        [x + halfW, y - halfH],
        [x - halfW, y + halfH],
        [x + halfW, y + halfH],
      ].every(([px, py]) => {
        const ll = projection.invert?.([px, py]);
        return ll ? geoContains(feature, ll) : false;
      });

    const placed: { x: number; y: number }[] = [];
    const collides = (x: number, y: number) =>
      placed.some((p) => Math.abs(p.x - x) < halfW * 2.3 && Math.abs(p.y - y) < halfH * 2.3);

    return anchors.flatMap(({ sigla, feature, x, y, w, h }) => {
      const avg = stats[sigla].avg;
      if (avg === null || w < halfW * 2.2 || h < halfH * 2.4) return [];
      // tenta o centro; se não couber, procura o ponto livre mais próximo dentro do estado
      const step = halfH;
      const reach = Math.min(4, Math.floor(Math.max(w, h) / 2 / step));
      const candidates: [number, number][] = [[x, y]];
      for (let i = -reach; i <= reach; i++)
        for (let j = -reach; j <= reach; j++)
          if (i || j) candidates.push([x + i * step, y + j * step]);
      candidates.sort((a, b) => Math.hypot(a[0] - x, a[1] - y) - Math.hypot(b[0] - x, b[1] - y));
      const spot = candidates.find(([cx, cy]) => !collides(cx, cy) && fits(feature, cx, cy));
      if (!spot) return [];
      placed.push({ x: spot[0], y: spot[1] });
      return [{ sigla, x: spot[0], y: spot[1], avg }];
    });
  }, [anchors, stats, font, projection]);

  return (
    <g aria-hidden="true" style={{ pointerEvents: "none" }}>
      {labels.map(({ sigla, x, y, avg }) => (
        <text
          key={sigla}
          x={x}
          y={y}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={font}
          fontWeight={700}
          fill="#09090b"
          style={{ fontVariantNumeric: "tabular-nums" }}
        >
          {formatAvg(avg)}
        </text>
      ))}
    </g>
  );
}

/** Ajustes finos onde o centro geométrico cai num lugar ruim (em unidades do mapa). */
const NUDGE: Partial<Record<UF, [number, number]>> = {
  AC: [2, 4],
  PE: [6, 0],
  MG: [4, 4],
  RS: [4, -4],
  PA: [0, 6],
};
