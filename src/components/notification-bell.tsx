"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Bell, BellOff, BellRing } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { ReviewItem } from "@/components/state-panel";
import { fetchReview } from "@/hooks/use-reviews";
import {
  disablePush,
  enablePush,
  fetchNotices,
  noticeTitle,
  pushState,
  unreadCount,
  type Notice,
  type PushState,
} from "@/lib/notifications";
import { relativeTime, type Review } from "@/lib/reviews";
import { statePath } from "@/lib/site";
import { cn } from "@/lib/utils";

/** De quanto em quanto tempo o sininho confere avisos novos com o site aberto. */
const POLL_MS = 60_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Sininho do cabeçalho: conta as respostas novas às avaliações e respostas
 * deste aparelho e abre a lista. Também liga a notificação do navegador e abre
 * a conversa quando a pessoa chega por uma notificação (?resposta=<id>).
 */
export function NotificationBell({ className }: { className?: string }) {
  const [items, setItems] = useState<Notice[]>([]);
  const [open, setOpen] = useState(false);
  const [thread, setThread] = useState<string | null>(null);

  const refresh = useCallback(() => {
    fetchNotices()
      .then(setItems)
      .catch(() => {
        /* sem rede: tenta de novo na próxima volta */
      });
  }, []);

  useEffect(() => {
    refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  // chegou pela notificação do navegador: abre a conversa direto
  useEffect(() => {
    const url = new URL(window.location.href);
    const id = url.searchParams.get("resposta");
    if (!id) return;
    url.searchParams.delete("resposta");
    window.history.replaceState(null, "", url);
    if (UUID_RE.test(id)) {
      setThread(id);
      setOpen(true);
    }
  }, []);

  // abrir a lista marca tudo como lido
  useEffect(() => {
    if (!open) return;
    fetchNotices(true)
      .then((list) => setItems(list.map((n) => ({ ...n, read: true }))))
      .catch(() => {});
  }, [open]);

  const unread = unreadCount(items);

  return (
    <>
      <Button
        variant="outline"
        size="icon-lg"
        className={cn("relative size-11 lg:size-9", className)}
        aria-label={unread > 0 ? `Avisos: ${unread} ${unread === 1 ? "resposta nova" : "respostas novas"}` : "Avisos"}
        onClick={() => {
          // a lista mostra as não lidas antes de marcar
          setThread(null);
          setOpen(true);
        }}
      >
        <Bell />
        {unread > 0 ? (
          <span className="absolute -top-1.5 -right-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-[#ef4444] px-1 text-[11px] leading-none font-semibold text-white tabular-nums">
            {unread > 9 ? "9+" : unread}
          </span>
        ) : null}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex max-h-[85dvh] flex-col gap-3 sm:max-w-md">
          {thread ? (
            <Thread reviewId={thread} onBack={() => setThread(null)} />
          ) : (
            <NoticeList items={items} onOpen={setThread} />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function NoticeList({ items, onOpen }: { items: Notice[]; onOpen: (reviewId: string) => void }) {
  return (
    <>
      <DialogTitle className="pr-8">Respostas</DialogTitle>
      <PushToggle />
      {items.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          Quando alguém responder uma avaliação ou resposta sua, o aviso aparece aqui.
        </p>
      ) : (
        <ul className="-mx-4 min-h-0 overflow-y-auto border-t border-border">
          {items.map((n) => (
            <li key={n.id} className="border-b border-border last:border-b-0">
              <button
                type="button"
                onClick={() => onOpen(n.review_id)}
                className="flex w-full gap-3 px-4 py-3 text-left hover:bg-secondary/60"
              >
                <span
                  className={cn(
                    "mt-1.5 size-2 shrink-0 rounded-full",
                    n.read ? "bg-transparent" : "bg-[#ef4444]",
                  )}
                  aria-hidden
                />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className={cn("text-sm", !n.read && "font-semibold")}>{noticeTitle(n)}</span>
                    <time dateTime={n.created_at} className="shrink-0 text-xs text-muted-foreground tabular-nums">
                      {relativeTime(n.created_at)}
                    </time>
                  </span>
                  <span className="mt-0.5 line-clamp-2 block text-sm break-words text-muted-foreground">
                    {n.origin_state ? `De ${n.origin_state}: ` : ""}
                    {n.comment}
                  </span>
                </span>
                {!n.read ? <span className="sr-only">(nova)</span> : null}
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** Ligar/desligar a notificação do navegador, com o aviso certo para cada caso. */
function PushToggle() {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    pushState()
      .then(setState)
      .catch(() => setState("unsupported"));
  }, []);

  if (state === null || state === "unsupported") return null;

  if (state === "needs-install") {
    return (
      <p className="rounded-lg bg-secondary/60 px-3 py-2 text-xs text-muted-foreground">
        Para receber notificação no iPhone, toque em <strong>Compartilhar</strong> e depois em{" "}
        <strong>Adicionar à Tela de Início</strong>. Abra o NotaBR por lá e ative aqui.
      </p>
    );
  }

  if (state === "denied") {
    return (
      <p className="flex items-center gap-2 rounded-lg bg-secondary/60 px-3 py-2 text-xs text-muted-foreground">
        <BellOff className="size-4 shrink-0" aria-hidden />
        As notificações deste site estão bloqueadas no navegador. Libere nas configurações do site
        para receber os avisos com o NotaBR fechado.
      </p>
    );
  }

  async function toggle() {
    setBusy(true);
    try {
      const next = state === "on" ? await disablePush() : await enablePush();
      setState(next);
      if (next === "on") toast.success("Notificações ativadas");
    } catch {
      toast.error("Não foi possível mudar as notificações");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center justify-between gap-3 rounded-lg bg-secondary/60 px-3 py-2">
      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <BellRing className="size-4 shrink-0" aria-hidden />
        {state === "on"
          ? "Você recebe notificação mesmo com o site fechado."
          : "Receba uma notificação mesmo com o site fechado."}
      </p>
      <Button size="sm" variant={state === "on" ? "outline" : "default"} disabled={busy} onClick={toggle}>
        {state === "on" ? "Desativar" : "Ativar"}
      </Button>
    </div>
  );
}

/** A avaliação com as respostas abertas, como no feed. */
function Thread({ reviewId, onBack }: { reviewId: string; onBack: () => void }) {
  const [review, setReview] = useState<Review | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const router = useRouter();
  useEffect(() => {
    setReview(undefined);
    setFailed(false);
    fetchReview(reviewId)
      .then(setReview)
      .catch(() => setFailed(true));
  }, [reviewId]);

  return (
    <>
      <div className="flex items-center gap-1 pr-8">
        <Button variant="ghost" size="icon-sm" aria-label="Voltar aos avisos" onClick={onBack}>
          <ArrowLeft />
        </Button>
        <DialogTitle>Conversa</DialogTitle>
      </div>
      <div className="-mx-4 min-h-0 overflow-y-auto px-4">
        {failed ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Não foi possível carregar a conversa.
          </p>
        ) : review === undefined ? (
          <div className="my-3 h-24 animate-pulse rounded bg-secondary/60" aria-busy="true" />
        ) : review === null ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Esta avaliação não existe mais.
          </p>
        ) : (
          <ul>
            <ReviewItem review={review} onOpenState={(uf) => router.push(statePath(uf))} openReplies />
          </ul>
        )}
      </div>
    </>
  );
}
