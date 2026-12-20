"use client";

import { toast } from "sonner";
import { enablePush, shouldOfferPush } from "@/lib/notifications";

/**
 * Depois de a pessoa escrever uma avaliação ou resposta, oferece uma vez a
 * notificação do navegador. O pedido de permissão só sai do clique em "Ativar".
 */
export function offerPush() {
  if (!shouldOfferPush()) return;
  toast("Quer ser avisado quando alguém responder?", {
    duration: 12000,
    action: {
      label: "Ativar",
      onClick: () => {
        enablePush()
          .then((s) => {
            if (s === "on") toast.success("Pronto! Você vai receber um aviso quando responderem.");
            else if (s === "denied") toast("Notificações bloqueadas. Os avisos ficam no sininho.");
          })
          .catch(() => toast.error("Não foi possível ativar as notificações"));
      },
    },
  });
}
