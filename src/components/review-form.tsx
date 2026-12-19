"use client";

import { useEffect, useRef, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { HumanCheck, TURNSTILE_SITE_KEY, type HumanCheckHandle } from "@/components/human-check";
import { MAX_COMMENT, heatColor, reviewSchema, type ReviewInput } from "@/lib/reviews";
import { STATES, UFS, type UF } from "@/lib/states";
import { alreadyReviewedMessage, useReviewedToday } from "@/lib/daily-limit";
import { cn } from "@/lib/utils";

const ufItems = UFS.map((uf) => ({ value: uf, label: `${uf} · ${STATES[uf]}` }));

type FormValues = {
  target_state: UF;
  origin_state: UF | "";
  rating: number;
  comment: string;
};

function ReviewFormBody({
  defaultTarget,
  onSubmit,
}: {
  defaultTarget: UF;
  onSubmit: (data: ReviewInput, token: string | null) => Promise<void> | void;
}) {
  const {
    control,
    register,
    handleSubmit,
    watch,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<FormValues, unknown, ReviewInput>({
    resolver: zodResolver(reviewSchema) as never,
    defaultValues: { target_state: defaultTarget, origin_state: "", rating: 0, comment: "" },
    mode: "onSubmit",
  });

  useEffect(() => {
    reset({ target_state: defaultTarget, origin_state: "", rating: 0, comment: "" });
  }, [defaultTarget, reset]);

  const comment = watch("comment") ?? "";
  const target = watch("target_state");
  // Uma avaliação por estado por dia: avisa antes de a pessoa preencher tudo
  const reviewed = useReviewedToday(target);

  // "Não sou um robô": só existe quando a chave do Turnstile está configurada
  const needsCheck = TURNSTILE_SITE_KEY !== "";
  const check = useRef<HumanCheckHandle>(null);
  const [token, setToken] = useState<string | null>(null);
  const [checkError, setCheckError] = useState(false);

  const submit = handleSubmit(async (data) => {
    if (reviewed) return;
    if (needsCheck && !token) {
      setCheckError(true);
      return;
    }
    try {
      await onSubmit(data, token);
    } finally {
      // cada verificação vale para um envio só
      if (needsCheck) check.current?.reset();
    }
  });

  return (
    <form
      onSubmit={submit}
      className="flex min-h-0 flex-1 flex-col"
      noValidate
    >
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 pb-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Estado avaliado" htmlFor="target_state">
            <Controller
              control={control}
              name="target_state"
              render={({ field }) => (
                <Select
                  items={ufItems}
                  value={field.value}
                  onValueChange={(v) => v && field.onChange(v)}
                >
                  <SelectTrigger id="target_state" className="h-11 w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ufItems.map((i) => (
                      <SelectItem key={i.value} value={i.value}>
                        {i.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>

          <Field label="Você é de" htmlFor="origin_state" error={errors.origin_state && "Obrigatório"}>
            <Controller
              control={control}
              name="origin_state"
              render={({ field }) => (
                <Select
                  items={ufItems}
                  value={field.value || null}
                  onValueChange={(v) => field.onChange(v ?? "")}
                >
                  <SelectTrigger
                    id="origin_state"
                    aria-invalid={!!errors.origin_state}
                    className="h-11 w-full"
                  >
                    <SelectValue placeholder="UF" />
                  </SelectTrigger>
                  <SelectContent>
                    {ufItems.map((i) => (
                      <SelectItem key={i.value} value={i.value}>
                        {i.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
        </div>

        {reviewed ? (
          <p
            role="alert"
            className="rounded-lg border border-[#f59e0b]/40 bg-[#f59e0b]/10 px-3 py-2.5 text-sm text-[#fbbf24]"
          >
            {alreadyReviewedMessage(STATES[target])}
          </p>
        ) : null}

        <Field label="Nota" error={errors.rating && "Escolha de 1 a 10"}>
          <Controller
            control={control}
            name="rating"
            render={({ field }) => (
              <div role="radiogroup" aria-label="Nota de 1 a 10" className="grid grid-cols-5 gap-2">
                {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => {
                  const active = field.value === n;
                  return (
                    <button
                      key={n}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => field.onChange(n)}
                      className={cn(
                        "h-12 rounded-lg border text-base font-semibold tabular-nums transition-colors",
                        active
                          ? "border-transparent text-[#09090b]"
                          : "border-border bg-background hover:bg-secondary",
                      )}
                      style={active ? { background: heatColor(n) } : undefined}
                    >
                      {n}
                    </button>
                  );
                })}
              </div>
            )}
          />
        </Field>

        <Field
          label="Comentário"
          htmlFor="comment"
          error={errors.comment?.message}
          aside={
            <span
              className={cn(
                "text-xs tabular-nums",
                comment.length > MAX_COMMENT ? "text-[#ef4444]" : "text-muted-foreground",
              )}
            >
              {comment.length}/{MAX_COMMENT}
            </span>
          }
        >
          <Textarea
            id="comment"
            rows={4}
            maxLength={MAX_COMMENT + 20}
            aria-invalid={!!errors.comment}
            className="min-h-24 resize-none text-base md:text-sm"
            {...register("comment")}
          />
        </Field>
        {needsCheck ? (
          <div className="flex flex-col gap-1.5">
            <HumanCheck
              ref={check}
              onToken={(t) => {
                setToken(t);
                if (t) setCheckError(false);
              }}
            />
            {checkError ? (
              <p className="text-xs text-[#ef4444]">Confirme que você não é um robô</p>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="border-t border-border p-4">
        <Button type="submit" disabled={isSubmitting || reviewed} className="h-12 w-full text-base">
          {isSubmitting
            ? "Enviando…"
            : reviewed
              ? `Você já avaliou ${target} hoje`
              : `Enviar nota para ${target}`}
        </Button>
      </div>
    </form>
  );
}

function Field({
  label,
  htmlFor,
  error,
  aside,
  children,
}: {
  label: string;
  htmlFor?: string;
  error?: string | false;
  aside?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between">
        <label htmlFor={htmlFor} className="text-xs font-medium text-muted-foreground">
          {label}
        </label>
        {aside}
      </div>
      {children}
      {error ? <p className="text-xs text-[#ef4444]">{error}</p> : null}
    </div>
  );
}

export function ReviewForm({
  open,
  onOpenChange,
  defaultTarget,
  onSubmit,
  isDesktop,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultTarget: UF;
  onSubmit: (data: ReviewInput, token: string | null) => Promise<void> | void;
  isDesktop: boolean;
}) {
  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="flex max-h-[90dvh] flex-col gap-0 p-0 sm:max-w-md">
          <DialogHeader className="p-4">
            <DialogTitle>Avaliar estado</DialogTitle>
          </DialogHeader>
          <ReviewFormBody defaultTarget={defaultTarget} onSubmit={onSubmit} />
        </DialogContent>
      </Dialog>
    );
  }
  return (
    <Drawer open={open} onOpenChange={onOpenChange} showSwipeHandle>
      <DrawerContent>
        <DrawerHeader className="pb-3 text-left">
          <DrawerTitle>Avaliar estado</DrawerTitle>
        </DrawerHeader>
        <ReviewFormBody defaultTarget={defaultTarget} onSubmit={onSubmit} />
      </DrawerContent>
    </Drawer>
  );
}
