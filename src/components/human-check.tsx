"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";

/** Chave pública do widget Cloudflare Turnstile. Sem ela, a verificação fica desligada. */
export const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";

type Turnstile = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  reset: (id?: string) => void;
  remove: (id?: string) => void;
};

declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let scriptPromise: Promise<void> | null = null;

function loadScript() {
  if (window.turnstile) return Promise.resolve();
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = SCRIPT_SRC;
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => {
        scriptPromise = null;
        reject(new Error("turnstile"));
      };
      document.head.appendChild(s);
    });
  }
  return scriptPromise;
}

export type HumanCheckHandle = { reset: () => void };

/** Caixa "Confirme que você é humano". Avisa o token (ou null quando expira). */
export const HumanCheck = forwardRef<HumanCheckHandle, { onToken: (t: string | null) => void }>(
  function HumanCheck({ onToken }, ref) {
    const box = useRef<HTMLDivElement>(null);
    const widget = useRef<string | null>(null);
    const cb = useRef(onToken);
    cb.current = onToken;
    const [failed, setFailed] = useState(false);

    useImperativeHandle(ref, () => ({
      reset: () => {
        cb.current(null);
        if (widget.current) window.turnstile?.reset(widget.current);
      },
    }));

    useEffect(() => {
      let alive = true;
      loadScript()
        .then(() => {
          if (!alive || !box.current || !window.turnstile) return;
          widget.current = window.turnstile.render(box.current, {
            sitekey: TURNSTILE_SITE_KEY,
            theme: "dark",
            language: "pt-br",
            size: "flexible",
            callback: (t: string) => cb.current(t),
            "expired-callback": () => cb.current(null),
            "error-callback": () => cb.current(null),
          });
        })
        .catch(() => alive && setFailed(true));
      return () => {
        alive = false;
        if (widget.current) window.turnstile?.remove(widget.current);
        widget.current = null;
      };
    }, []);

    if (failed) {
      return (
        <p className="text-xs text-[#ef4444]">
          Não foi possível carregar a verificação. Recarregue a página.
        </p>
      );
    }
    return <div ref={box} className="min-h-[65px] w-full" />;
  },
);
