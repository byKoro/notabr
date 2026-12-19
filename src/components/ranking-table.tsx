"use client";

import { useMemo, useState } from "react";
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type SortingState,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp } from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { STATES, UFS, type UF } from "@/lib/states";
import {
  filterByMode,
  formatAvg,
  heatColor,
  isResident,
  stats,
  type MapMode,
  type Review,
} from "@/lib/reviews";
import { cn } from "@/lib/utils";

type Row = {
  uf: UF;
  name: string;
  avg: number | null;
  count: number;
  resAvg: number | null;
  visAvg: number | null;
};

const col = createColumnHelper<Row>();

// estados sem voto sempre no fim, qualquer que seja a direção
const nullsLast = (a: number | null, b: number | null, desc: boolean) => {
  if (a === null && b === null) return 0;
  if (a === null) return desc ? -1 : 1;
  if (b === null) return desc ? 1 : -1;
  return a - b;
};

export function RankingTable({
  reviews,
  mode,
  onSelect,
}: {
  reviews: Review[];
  mode: MapMode;
  onSelect: (uf: UF) => void;
}) {
  const [sorting, setSorting] = useState<SortingState>([{ id: "avg", desc: true }]);

  const data = useMemo<Row[]>(() => {
    const scoped = filterByMode(reviews, mode);
    return UFS.map((uf) => {
      const all = reviews.filter((r) => r.target_state === uf);
      const s = stats(scoped.filter((r) => r.target_state === uf));
      return {
        uf,
        name: STATES[uf],
        avg: s.avg,
        count: s.count,
        resAvg: stats(all.filter(isResident)).avg,
        visAvg: stats(all.filter((r) => !isResident(r))).avg,
      };
    });
  }, [reviews, mode]);

  const columns = useMemo(
    () => [
      col.display({
        id: "pos",
        header: "#",
        cell: () => null, // posição calculada na renderização da linha
        meta: { className: "w-10 text-muted-foreground" },
      }),
      col.accessor("name", {
        header: "Estado",
        cell: (ctx) => (
          <span className="flex items-baseline gap-2">
            <span className="w-6 shrink-0 font-semibold">{ctx.row.original.uf}</span>
            <span className="truncate text-muted-foreground">{ctx.getValue()}</span>
          </span>
        ),
      }),
      col.accessor("avg", {
        header: "Nota",
        sortingFn: (a, b) =>
          nullsLast(a.original.avg, b.original.avg, false) ||
          a.original.count - b.original.count,
        cell: (ctx) => (
          <span className="font-semibold" style={{ color: ctx.getValue() === null ? undefined : heatColor(ctx.getValue()) }}>
            {formatAvg(ctx.getValue())}
          </span>
        ),
        meta: { className: "text-right" },
      }),
      col.accessor("count", {
        header: "Votos",
        meta: { className: "text-right text-muted-foreground" },
      }),
      col.accessor("resAvg", {
        header: "Moradores",
        sortingFn: (a, b) => nullsLast(a.original.resAvg, b.original.resAvg, false),
        cell: (ctx) => formatAvg(ctx.getValue()),
        meta: { className: "hidden text-right md:table-cell" },
      }),
      col.accessor("visAvg", {
        header: "Visitantes",
        sortingFn: (a, b) => nullsLast(a.original.visAvg, b.original.visAvg, false),
        cell: (ctx) => formatAvg(ctx.getValue()),
        meta: { className: "hidden text-right md:table-cell" },
      }),
    ],
    [],
  );

  const table = useReactTable({
    data,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  // mantém sem-votos no final mesmo em ordem decrescente
  const rows = useMemo(() => {
    const sorted = table.getSortedRowModel().rows;
    const sortKey = sorting[0]?.id as keyof Row | undefined;
    if (!sortKey || !["avg", "resAvg", "visAvg"].includes(sortKey)) return sorted;
    return [
      ...sorted.filter((r) => r.original[sortKey] !== null),
      ...sorted.filter((r) => r.original[sortKey] === null),
    ];
  }, [table, sorting]);

  return (
    <Table className="tabular-nums">
      <TableHeader>
        {table.getHeaderGroups().map((hg) => (
          <TableRow key={hg.id} className="hover:bg-transparent">
            {hg.headers.map((h) => {
              const meta = h.column.columnDef.meta as { className?: string } | undefined;
              const sorted = h.column.getIsSorted();
              const canSort = h.column.getCanSort();
              return (
                <TableHead key={h.id} className={cn("h-11 text-xs", meta?.className)}>
                  {canSort ? (
                    <button
                      type="button"
                      onClick={h.column.getToggleSortingHandler()}
                      className={cn(
                        "inline-flex h-11 items-center gap-1 hover:text-foreground",
                        sorted && "text-foreground",
                      )}
                    >
                      {flexRender(h.column.columnDef.header, h.getContext())}
                      {sorted === "desc" ? (
                        <ArrowDown className="size-3" />
                      ) : sorted === "asc" ? (
                        <ArrowUp className="size-3" />
                      ) : null}
                    </button>
                  ) : (
                    flexRender(h.column.columnDef.header, h.getContext())
                  )}
                </TableHead>
              );
            })}
          </TableRow>
        ))}
      </TableHeader>
      <TableBody>
        {rows.map((row, i) => (
          <TableRow
            key={row.id}
            tabIndex={0}
            onClick={() => onSelect(row.original.uf)}
            onKeyDown={(e) => e.key === "Enter" && onSelect(row.original.uf)}
            className="h-12 cursor-pointer"
          >
            {row.getVisibleCells().map((cell) => {
              const meta = cell.column.columnDef.meta as { className?: string } | undefined;
              return (
                <TableCell
                  key={cell.id}
                  className={cn(meta?.className, cell.column.id === "name" && "w-full")}
                >
                  {cell.column.id === "pos"
                    ? row.original.avg === null
                      ? "—"
                      : i + 1
                    : flexRender(cell.column.columnDef.cell, cell.getContext())}
                </TableCell>
              );
            })}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
