"use client";

import { useCallback, useEffect, useState } from "react";
import { BellOff, BellRing, Loader2 } from "lucide-react";

type PushState =
  | "loading"
  | "enabled"
  | "available"
  | "denied"
  | "unsupported"
  | "needs-install"
  | "unconfigured";

function urlBase64ToUint8Array(value: string) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
  const decoded = window.atob(padded);
  return Uint8Array.from(decoded, (char) => char.charCodeAt(0));
}

function isAppleMobileBrowser() {
  return /iPhone|iPad|iPod/i.test(navigator.userAgent);
}

function isStandalone() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function PushNotificationsControl() {
  const [state, setState] = useState<PushState>("loading");
  const [busy, setBusy] = useState(false);
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;

  const inspect = useCallback(async () => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
      setState("unsupported");
      return;
    }
    if (isAppleMobileBrowser() && !isStandalone()) {
      setState("needs-install");
      return;
    }
    if (!publicKey) {
      setState("unconfigured");
      return;
    }

    const registration = await navigator.serviceWorker.register("/sw.js", {
      scope: "/",
    });
    await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();

    if (Notification.permission === "denied") setState("denied");
    else if (subscription) setState("enabled");
    else setState("available");
  }, [publicKey]);

  useEffect(() => {
    // Deferring prevents a state transition during React's effect flush.
    const timer = window.setTimeout(() => {
      inspect().catch(() => setState("unsupported"));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [inspect]);

  const enable = async () => {
    if (state === "needs-install") {
      alert(
        "No iPhone/iPad, abra o menu Compartilhar do Safari, toque em ‘Adicionar à Tela de Início’ e abra o Bella Lash pelo ícone instalado. Depois volte aqui para ativar as notificações."
      );
      return;
    }
    if (state === "denied") {
      alert(
        "As notificações estão bloqueadas para este app. Libere-as nos Ajustes/Configurações do dispositivo e tente novamente."
      );
      return;
    }
    if (state === "unconfigured") {
      alert("As chaves de notificações ainda não foram configuradas no servidor.");
      return;
    }
    if (state !== "available") return;

    try {
      setBusy(true);
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "available");
        return;
      }

      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey!),
      });
      const response = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_push_subscription",
          subscription: subscription.toJSON(),
        }),
      });
      if (!response.ok) throw new Error("Não foi possível salvar a inscrição.");
      setState("enabled");
    } catch (error) {
      console.error("Erro ao ativar notificações:", error);
      alert("Não foi possível ativar as notificações neste aparelho.");
      await inspect();
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    try {
      setBusy(true);
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        await fetch("/api/admin", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "remove_push_subscription",
            endpoint: subscription.endpoint,
          }),
        });
        await subscription.unsubscribe();
      }
      setState("available");
    } finally {
      setBusy(false);
    }
  };

  const title =
    state === "enabled"
      ? "Notificações do aparelho ativadas"
      : state === "needs-install"
      ? "Instale o app na Tela de Início para receber notificações no iPhone/iPad"
      : state === "denied"
      ? "Notificações bloqueadas nas configurações do dispositivo"
      : "Ativar notificações do aparelho";

  return (
    <button
      type="button"
      onClick={state === "enabled" ? disable : enable}
      disabled={busy || state === "loading" || state === "unsupported"}
      aria-label={title}
      title={title}
      className={`w-10 h-10 rounded-full flex items-center justify-center relative smooth-press cursor-pointer disabled:cursor-not-allowed ${
        state === "enabled"
          ? "bg-[#DCFCE7] text-[#059669]"
          : "bg-[#F4F1EC] hover:bg-[#EAE5DD] text-[#111111]"
      }`}
    >
      {busy || state === "loading" ? (
        <Loader2 className="w-[18px] h-[18px] animate-spin" />
      ) : state === "enabled" ? (
        <BellRing className="w-[18px] h-[18px] stroke-[2]" />
      ) : (
        <BellOff className="w-[18px] h-[18px] stroke-[2]" />
      )}
    </button>
  );
}
