import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { geoMercator, geoPath } from "d3-geo";
import { feature } from "topojson-client";
import type { Topology, GeometryCollection } from "topojson-specification";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import { STATES, UFS, isUF, type UF } from "@/lib/states";

// Uma imagem de prévia por estado, gerada no build: /estado/sp/og.png.
// É uma rota comum (e não opengraph-image.tsx) porque no export estático o
// arquivo precisa terminar em .png para o GitHub Pages servir como imagem.
export const dynamic = "force-static";
export const dynamicParams = false;

const size = { width: 1200, height: 630 };

export function generateStaticParams() {
  return UFS.map((uf) => ({ uf: uf.toLowerCase() }));
}

type StateProps = { sigla: string; name: string };

async function loadStates() {
  const raw = await readFile(join(process.cwd(), "public/br-states.json"), "utf8");
  const topo = JSON.parse(raw) as Topology<{ states: GeometryCollection<StateProps> }>;
  return feature(topo, topo.objects.states) as FeatureCollection<Geometry, StateProps>;
}

const MAP = { x: 600, y: 30, w: 570, h: 570 };

export async function GET(_req: Request, { params }: { params: Promise<{ uf: string }> }) {
  const raw = (await params).uf.toUpperCase();
  const uf: UF = isUF(raw) ? raw : "SP";
  const name = STATES[uf];

  const [states, bold, regular] = await Promise.all([
    loadStates(),
    readFile(join(process.cwd(), "src/assets/fonts/Geist-Bold.ttf")),
    readFile(join(process.cwd(), "src/assets/fonts/Geist-Regular.ttf")),
  ]);

  const projection = geoMercator().fitSize([MAP.w, MAP.h], states);
  const path = geoPath(projection);
  const target = states.features.find((f) => f.properties.sigla === uf) as Feature<
    Geometry,
    StateProps
  >;
  const [[x0, y0], [x1, y1]] = path.bounds(target);
  // Estados pequenos (DF, SE, AL…) ganham um anel para ninguém perder de vista.
  const small = Math.max(x1 - x0, y1 - y0) < 40;
  const [cx, cy] = path.centroid(target);

  // Nomes longos ("Rio Grande do Norte") precisam de fonte menor.
  const titleSize = name.length > 16 ? 76 : name.length > 11 ? 92 : 108;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          background: "#09090b",
          color: "#fafafa",
          fontFamily: "Geist",
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            width: 600,
            padding: "72px 0 72px 72px",
          }}
        >
          <div style={{ display: "flex", fontSize: 30 }}>
            <span style={{ fontWeight: 700 }}>NotaBR</span>
            <span style={{ color: "#a1a1aa" }}>&nbsp;· 27 UFs</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", marginTop: "auto" }}>
            <span style={{ fontSize: 36, color: "#8b5cf6", fontWeight: 700 }}>{uf}</span>
            <span
              style={{
                fontSize: titleSize,
                fontWeight: 700,
                lineHeight: 1.02,
                letterSpacing: -2,
                marginTop: 8,
              }}
            >
              {name}
            </span>
            <span
              style={{ fontSize: 32, color: "#a1a1aa", marginTop: 28, lineHeight: 1.3, maxWidth: 470 }}
            >
              Qual nota você dá? Moradores e visitantes avaliam de 1 a 10.
            </span>
          </div>
        </div>
        <svg
          width={MAP.w}
          height={MAP.h}
          viewBox={`0 0 ${MAP.w} ${MAP.h}`}
          style={{ position: "absolute", left: MAP.x, top: MAP.y }}
        >
          {states.features.map((f) => (
            <path
              key={f.properties.sigla}
              d={path(f) ?? ""}
              fill={f.properties.sigla === uf ? "#8b5cf6" : "#27272a"}
              stroke="#09090b"
              strokeWidth={1.5}
            />
          ))}
          {small ? (
            <circle cx={cx} cy={cy} r={26} fill="none" stroke="#8b5cf6" strokeWidth={4} />
          ) : null}
        </svg>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: "Geist", data: bold, weight: 700, style: "normal" },
        { name: "Geist", data: regular, weight: 400, style: "normal" },
      ],
    },
  );
}
