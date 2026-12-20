"use client";

import { useEffect } from "react";

// Depois de um deploy, um navegador com a página antiga em cache (o GitHub Pages
// guarda por até 10 minutos) pede arquivos de _next/static que não existem mais
// e a página quebra com ChunkLoadError. Nesse caso recarregamos uma vez, já com
// a versão nova; se mesmo assim falhar, mostramos o botão para tentar de novo.

const KEY = "notabr:recarregou";

function isStaleBuild(error: Error) {
  return (
    error?.name === "ChunkLoadError" ||
    /Loading (CSS )?chunk [\w-]+ failed|Failed to fetch dynamically imported module/i.test(
      error?.message ?? "",
    )
  );
}

export default function GlobalError({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => {
    if (!isStaleBuild(error)) return;
    try {
      const last = Number(sessionStorage.getItem(KEY) || 0);
      if (Date.now() - last < 30_000) return; // já recarregou agora há pouco
      sessionStorage.setItem(KEY, String(Date.now()));
    } catch {
      return;
    }
    window.location.reload();
  }, [error]);

  return (
    <html lang="pt-BR" className="dark">
      <body
        style={{
          margin: 0,
          minHeight: "100dvh",
          display: "grid",
          placeItems: "center",
          background: "#09090b",
          color: "#fafafa",
          fontFamily: "system-ui, sans-serif",
        }}
      >
        <div style={{ textAlign: "center", padding: 24 }}>
          <p style={{ marginBottom: 16 }}>
            {isStaleBuild(error) ? "O NotaBR foi atualizado. Carregando a versão nova…" : "Algo deu errado."}
          </p>
          <button
            type="button"
            onClick={() => (isStaleBuild(error) ? window.location.reload() : reset())}
            style={{
              height: 40,
              padding: "0 16px",
              borderRadius: 8,
              border: "1px solid #27272a",
              background: "#18181b",
              color: "#fafafa",
              cursor: "pointer",
            }}
          >
            Recarregar
          </button>
        </div>
      </body>
    </html>
  );
}
