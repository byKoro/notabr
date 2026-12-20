"use client";

import { useEffect, useRef, useState } from "react";
import { MessageCircle, ThumbsDown, ThumbsUp } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { HumanCheck, TURNSTILE_SITE_KEY, type HumanCheckHandle } from "@/components/human-check";
import {
  applyVote,
  fetchReplies,
  rememberVote,
  saveOrigin,
  savedOrigin,
  sendReply,
  sendVote,
  toggleVote,
  useMyVote,
  type Counts,
} from "@/lib/interactions";
import { relativeTime, replySchema, type Reply, type Review } from "@/lib/reviews";
import { STATES, UFS, type UF } from "@/lib/states";
import { cn } from "@/lib/utils";
import { offerPush } from "@/components/push-offer";

// a caixa fechada mostra só a sigla; a lista aberta mostra o nome também
const ufItems = UFS.map((uf) => ({ value: uf, label: uf }));

/** 👍, 👎 e "Responder" embaixo de cada avaliação, com as respostas abrindo ali mesmo. */
export function ReviewActions({
  review,
  defaultOpen = false,
}: {
  review: Review;
  /** Já abre com as respostas à mostra (ao chegar por um aviso). */
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [replyCount, setReplyCount] = useState(review.reply_count);
  useEffect(() => setReplyCount(review.reply_count), [review.reply_count]);

  return (
    <div className="mt-1.5">
      <div className="-ml-2 flex items-center gap-1">
        <Reactions review={review} />
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className={cn(
            "inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground",
            open && "text-foreground",
          )}
        >
          <MessageCircle className="size-4" aria-hidden />
          {replyCount === 0
            ? "Responder"
            : `${replyCount} ${replyCount === 1 ? "resposta" : "respostas"}`}
        </button>
      </div>
      {open ? (
        <Replies
          reviewId={review.id}
          target={review.target_state}
          count={replyCount}
          onSent={() => setReplyCount((n) => n + 1)}
        />
      ) : null}
    </div>
  );
}

function Reactions({ review }: { review: Review }) {
  const vote = useMyVote(review.id);
  const [counts, setCounts] = useState<Counts>({ up: review.up_count, down: review.down_count });
  const [busy, setBusy] = useState(false);
  useEffect(
    () => setCounts({ up: review.up_count, down: review.down_count }),
    [review.up_count, review.down_count],
  );

  async function react(clicked: 1 | -1) {
    const prev = vote;
    const next = toggleVote(prev, clicked);
    const before = counts;
    // mostra na hora; o servidor confirma com as contagens de verdade
    setCounts(applyVote(before, prev, next));
    rememberVote(review.id, next);
    setBusy(true);
    try {
      setCounts(await sendVote(review.id, next));
    } catch (e) {
      setCounts(before);
      rememberVote(review.id, prev);
      toast.error(e instanceof Error ? e.message : "Não foi possível reagir");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <ReactionButton
        label="Gostei"
        active={vote === 1}
        count={counts.up}
        color="#22c55e"
        disabled={busy}
        onClick={() => react(1)}
      >
        <ThumbsUp className="size-4" aria-hidden fill={vote === 1 ? "currentColor" : "none"} />
      </ReactionButton>
      <ReactionButton
        label="Não gostei"
        active={vote === -1}
        count={counts.down}
        color="#ef4444"
        disabled={busy}
        onClick={() => react(-1)}
      >
        <ThumbsDown className="size-4" aria-hidden fill={vote === -1 ? "currentColor" : "none"} />
      </ReactionButton>
    </>
  );
}

function ReactionButton({
  label,
  active,
  count,
  color,
  disabled,
  onClick,
  children,
}: {
  label: string;
  active: boolean;
  count: number;
  color: string;
  disabled: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={`${label} (${count})`}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-md px-2 text-xs tabular-nums transition-colors hover:bg-secondary disabled:pointer-events-none",
        active ? "" : "text-muted-foreground hover:text-foreground",
      )}
      style={active ? { color } : undefined}
    >
      {children}
      {count > 0 ? <span>{count}</span> : null}
    </button>
  );
}

function Replies({
  reviewId,
  target,
  count,
  onSent,
}: {
  reviewId: string;
  /** Estado da avaliação: quem é de lá aparece como "Morador". */
  target: UF;
  count: number;
  onSent: () => void;
}) {
  const [replies, setReplies] = useState<Reply[] | null>(count === 0 ? [] : null);
  const [loadError, setLoadError] = useState(false);

  const load = () => {
    setLoadError(false);
    fetchReplies(reviewId)
      .then(setReplies)
      .catch(() => setLoadError(true));
  };
  useEffect(() => {
    if (count > 0) load();
    // só ao abrir: depois, as respostas enviadas daqui entram direto na lista
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewId]);

  return (
    <div className="mt-1 border-l-2 border-border pl-3">
      {loadError ? (
        <div className="flex items-center gap-3 py-2 text-xs text-muted-foreground">
          Não foi possível carregar as respostas.
          <Button variant="outline" size="sm" onClick={load}>
            Tentar de novo
          </Button>
        </div>
      ) : replies === null ? (
        <div className="my-2 h-8 animate-pulse rounded bg-secondary/60" aria-busy="true" />
      ) : replies.length > 0 ? (
        <ul aria-label="Respostas">
          {replies.map((r) => (
            <li key={r.id} className="py-1.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                {r.origin_state ? (
                  <span
                    className={cn(
                      "rounded px-1.5 py-0.5 font-medium",
                      r.origin_state === target
                        ? "bg-secondary text-foreground"
                        : "border border-border",
                    )}
                  >
                    {r.origin_state === target ? "Morador" : `De ${r.origin_state}`}
                  </span>
                ) : null}
                <time dateTime={r.created_at} className="tabular-nums">
                  {relativeTime(r.created_at)}
                </time>
              </div>
              <p className="text-sm leading-snug break-words text-foreground/90">{r.comment}</p>
            </li>
          ))}
        </ul>
      ) : null}
      <ReplyForm
        reviewId={reviewId}
        onSent={(r) => {
          setReplies((prev) => [...(prev ?? []), r]);
          onSent();
        }}
      />
    </div>
  );
}

function ReplyForm({ reviewId, onSent }: { reviewId: string; onSent: (r: Reply) => void }) {
  const [text, setText] = useState("");
  const [origin, setOrigin] = useState<UF | "">("");
  useEffect(() => setOrigin(savedOrigin()), []);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const needsCheck = TURNSTILE_SITE_KEY !== "";
  const check = useRef<HumanCheckHandle>(null);
  const [token, setToken] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = replySchema.safeParse(text);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Resposta inválida");
      return;
    }
    if (!origin) {
      setError("Diga de qual estado você é");
      return;
    }
    if (needsCheck && !token) {
      setError("Confirme que você não é um robô");
      return;
    }
    setSending(true);
    try {
      const r = await sendReply(reviewId, origin, parsed.data, token);
      saveOrigin(origin);
      setText("");
      setToken(null);
      setError(null);
      onSent(r);
      offerPush();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao enviar");
    } finally {
      setSending(false);
      // cada verificação vale para um envio só
      if (needsCheck) check.current?.reset();
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-2 py-2">
      <Textarea
        aria-label="Sua resposta"
        placeholder="Escreva uma resposta…"
        rows={2}
        maxLength={300}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          if (e.target.value === "") setToken(null); // a caixa some e o token vai junto
          if (error) setError(null);
        }}
        className="min-h-16 resize-none text-base md:text-sm"
      />
      {/* a verificação só carrega quando a pessoa começa a escrever */}
      {needsCheck && text.length > 0 ? (
        <HumanCheck
          ref={check}
          onToken={(t) => {
            setToken(t);
            if (t && error === "Confirme que você não é um robô") setError(null);
          }}
        />
      ) : null}
      <div className="flex items-center justify-between gap-3">
        <p className={cn("text-xs", error ? "text-[#ef4444]" : "text-muted-foreground")}>
          {error ?? (text.length > 0 ? `${text.trim().length}/280` : "")}
        </p>
        <div className="flex shrink-0 items-center gap-2">
          <Select
            items={ufItems}
            value={origin || null}
            onValueChange={(v) => {
              setOrigin((v as UF | null) ?? "");
              if (error === "Diga de qual estado você é") setError(null);
            }}
          >
            <SelectTrigger
              aria-label="Você é de qual estado?"
              aria-invalid={error === "Diga de qual estado você é"}
              size="sm"
              className="w-28"
            >
              <SelectValue placeholder="Você é de" />
            </SelectTrigger>
            <SelectContent>
              {ufItems.map((i) => (
                <SelectItem key={i.value} value={i.value}>
                  {i.value} · {STATES[i.value]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button type="submit" size="sm" disabled={sending || text.trim().length === 0}>
            {sending ? "Enviando…" : "Responder"}
          </Button>
        </div>
      </div>
    </form>
  );
}
