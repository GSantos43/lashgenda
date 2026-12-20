"use client";

import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Gift,
  Loader2,
  QrCode,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { AnimatedModal } from "@/components/AnimatedModal";
import {
  buildLoyaltyQrWhatsappMessage,
  buildLoyaltyRedeemUrl,
  formatClientPhoneBR,
} from "@/lib/loyalty";

export interface LoyaltyTokenDTO {
  id: number;
  token: string;
  clientId: number;
  clientPhone: string;
  clientName: string;
  appointmentId: number | null;
  serviceName: string;
  status: string;
  expiresAt: string;
  redeemedAt: string | null;
  createdAt: string;
  redeemOrigin?: string;
}

interface LoyaltyQrModalProps {
  token: LoyaltyTokenDTO | null;
  onClose: () => void;
  onRedeemed?: (token: LoyaltyTokenDTO) => void;
  onCanceled?: (tokenId: number) => void;
}

function formatExpirationBR(iso: string): string {
  try {
    const dt = new Date(iso);
    return new Intl.DateTimeFormat("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(dt);
  } catch {
    return iso;
  }
}

export function LoyaltyQrModal({
  token,
  onClose,
  onRedeemed,
  onCanceled,
}: LoyaltyQrModalProps) {
  const [tokenOverride, setTokenOverride] = useState<{
    sourceId: number;
    token: LoyaltyTokenDTO;
    rewardUnlocked: boolean;
  } | null>(null);
  const [qrState, setQrState] = useState<{ url: string; dataUrl: string }>({
    url: "",
    dataUrl: "",
  });
  const [copied, setCopied] = useState(false);
  const [checking, setChecking] = useState(false);
  const [canceling, setCanceling] = useState(false);

  const liveToken =
    token && tokenOverride && tokenOverride.sourceId === token.id
      ? tokenOverride.token
      : token;
  const rewardUnlocked = Boolean(
    token &&
      tokenOverride &&
      tokenOverride.sourceId === token.id &&
      tokenOverride.rewardUnlocked
  );

  const baseOrigin =
    liveToken?.redeemOrigin ||
    (typeof window !== "undefined" ? window.location.origin : "");

  const redeemUrl =
    liveToken && baseOrigin
      ? buildLoyaltyRedeemUrl(baseOrigin, liveToken.token)
      : "";

  const qrDataUrl =
    redeemUrl && qrState.url === redeemUrl ? qrState.dataUrl : "";

  useEffect(() => {
    if (!redeemUrl) return;
    let cancelled = false;
    QRCode.toDataURL(redeemUrl, {
      width: 280,
      margin: 2,
      color: {
        dark: "#18181B",
        light: "#FFFFFF",
      },
      errorCorrectionLevel: "M",
    })
      .then((dataUrl) => {
        if (!cancelled) setQrState({ url: redeemUrl, dataUrl });
      })
      .catch((err) => {
        console.error("Erro ao gerar QR Code:", err);
      });

    return () => {
      cancelled = true;
    };
  }, [redeemUrl]);

  // Poll token status every 3.5s while pending so the screen reacts instantly when client scans
  useEffect(() => {
    if (!liveToken || liveToken.status !== "pendente") return;

    let stopped = false;
    const poll = async () => {
      try {
        const res = await fetch("/api/admin", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "check_loyalty_token_status",
            tokenId: liveToken.id,
          }),
        });
        if (!res.ok || stopped) return;
        const data = await res.json();
        if (data?.loyaltyToken && data.loyaltyToken.status !== liveToken.status) {
          const unlocked = Boolean(
            data.loyaltyToken.status === "resgatado" &&
              data.clientCounters &&
              data.clientCounters.loyaltyCurrentStamps === 0 &&
              data.clientCounters.freeMaintenancesAvailable > 0
          );
          setTokenOverride({
            sourceId: liveToken.id,
            token: data.loyaltyToken,
            rewardUnlocked: unlocked,
          });
          if (data.loyaltyToken.status === "resgatado") {
            onRedeemed?.(data.loyaltyToken);
          }
        }
      } catch {
        // silent network retry on next tick
      }
    };

    const interval = setInterval(poll, 3500);
    return () => {
      stopped = true;
      clearInterval(interval);
    };
  }, [liveToken, onRedeemed]);

  const handleManualCheck = async () => {
    if (!liveToken || checking) return;
    setChecking(true);
    try {
      const res = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "check_loyalty_token_status",
          tokenId: liveToken.id,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.loyaltyToken) {
          const unlocked = Boolean(
            data.loyaltyToken.status === "resgatado" &&
              data.clientCounters &&
              data.clientCounters.loyaltyCurrentStamps === 0 &&
              data.clientCounters.freeMaintenancesAvailable > 0
          );
          setTokenOverride({
            sourceId: liveToken.id,
            token: data.loyaltyToken,
            rewardUnlocked: unlocked,
          });
          if (data.loyaltyToken.status === "resgatado") {
            onRedeemed?.(data.loyaltyToken);
          }
        }
      }
    } finally {
      setChecking(false);
    }
  };

  const handleCopyLink = async () => {
    if (!redeemUrl) return;
    try {
      await navigator.clipboard.writeText(redeemUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // ignore clipboard error
    }
  };

  const handleSendWhatsapp = () => {
    if (!liveToken || !redeemUrl) return;
    const clean = liveToken.clientPhone.replace(/\D/g, "");
    const full = clean.startsWith("55") ? clean : `55${clean}`;
    const text = buildLoyaltyQrWhatsappMessage({
      clientName: liveToken.clientName,
      serviceName: liveToken.serviceName,
      redeemUrl,
    });
    window.open(
      `https://api.whatsapp.com/send?phone=${full}&text=${encodeURIComponent(text)}`,
      "_blank",
      "noopener,noreferrer"
    );
  };

  const handleCancelToken = async () => {
    if (!liveToken || canceling) return;
    setCanceling(true);
    try {
      const res = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "cancel_loyalty_qr",
          tokenId: liveToken.id,
        }),
      });
      if (res.ok) {
        onCanceled?.(liveToken.id);
        onClose();
      }
    } finally {
      setCanceling(false);
    }
  };

  const isPending = liveToken?.status === "pendente";
  const isRedeemed = liveToken?.status === "resgatado";
  const isExpired = liveToken?.status === "expirado";

  return (
    <AnimatedModal
      open={Boolean(liveToken)}
      onClose={onClose}
      maxWidthClass="max-w-[400px]"
      roundedClass="rounded-[28px]"
      paddingClass="p-5"
      centerOnMobile
      cardClassName="max-h-[92vh] overflow-y-auto"
    >
      {liveToken && (
        <>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-[#18181B] text-[#C5A880] flex items-center justify-center shrink-0">
                <QrCode className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-extrabold text-[#111111] truncate">
                  QR Code Fidelidade
                </h3>
                <p className="text-[11px] text-[#78716C] truncate">
                  {liveToken.clientName} • {formatClientPhoneBR(liveToken.clientPhone)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="w-8 h-8 rounded-full bg-[#F4F1EC] hover:bg-[#EAE5DD] flex items-center justify-center text-[#111111] shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {liveToken.serviceName && (
            <p className="text-xs font-bold text-[#111111] text-center">
              {liveToken.serviceName}
            </p>
          )}

          {isRedeemed ? (
            <div className="py-5 px-2 text-center space-y-2.5">
              <div className="flex justify-center">
                {rewardUnlocked ? (
                  <Gift className="w-12 h-12 text-[#C5A880]" />
                ) : (
                  <CheckCircle2 className="w-12 h-12 text-[#10B981]" />
                )}
              </div>
              <h4 className="text-base font-extrabold text-[#111111]">
                {rewardUnlocked
                  ? "5º Carimbo! Procedimento Gratuito Liberado!"
                  : "Carimbo Confirmado!"}
              </h4>
              <p className="text-xs text-[#78716C] leading-relaxed">
                {liveToken.clientName} escaneou o QR Code e o cartão fidelidade
                foi preenchido com sucesso.
              </p>
            </div>
          ) : isExpired ? (
            <div className="py-6 px-4 rounded-2xl bg-amber-50 border border-amber-200 text-center space-y-2">
              <Clock className="w-8 h-8 mx-auto text-amber-600" />
              <p className="text-sm font-extrabold text-amber-900">
                QR Code Expirado
              </p>
              <p className="text-xs text-amber-800">
                A validade de 7 dias expirou. Feche e gere um novo QR Code.
              </p>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3">
              <div
                style={{ backgroundColor: "#FFFFFF" }}
                className="p-3.5 rounded-3xl border-2 border-[#18181B]/10 shadow-sm"
              >
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt={`QR Code fidelidade para ${liveToken.clientName}`}
                    className="w-[228px] h-[228px] block rounded-xl"
                  />
                ) : (
                  <div className="w-[228px] h-[228px] flex items-center justify-center">
                    <Loader2 className="w-6 h-6 animate-spin text-[#78716C]" />
                  </div>
                )}
              </div>

              <div className="text-center space-y-1">
                <p className="text-xs font-bold text-[#111111]">
                  Peça para a cliente apontar a câmera do celular
                </p>
                <p className="text-[11px] text-[#78716C] flex items-center justify-center gap-1">
                  <Clock className="w-3 h-3" />
                  <span>
                    Uso único • válido até {formatExpirationBR(liveToken.expiresAt)}
                  </span>
                </p>
              </div>
            </div>
          )}

          {isPending && (
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={handleSendWhatsapp}
                className="w-full py-3 px-4 rounded-2xl bg-[#059669] hover:bg-[#047857] text-[#D8F3DC] font-extrabold text-xs flex items-center justify-center gap-2 smooth-press cursor-pointer"
              >
                <span>Enviar link no WhatsApp</span>
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="py-2.5 px-3 rounded-xl bg-[#FAF8F5] hover:bg-[#F2EFE9] border border-[#E5E0D8] text-[#111111] font-bold text-xs flex items-center justify-center gap-1.5 smooth-press cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#059669]" />
                      <span>Copiado!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copiar link</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={checking}
                  onClick={handleManualCheck}
                  className="py-2.5 px-3 rounded-xl bg-[#FAF8F5] hover:bg-[#F2EFE9] border border-[#E5E0D8] text-[#111111] font-bold text-xs flex items-center justify-center gap-1.5 smooth-press cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${checking ? "animate-spin" : ""}`}
                  />
                  <span>Verificar</span>
                </button>
              </div>

              <button
                type="button"
                disabled={canceling}
                onClick={handleCancelToken}
                className="w-full py-2 text-[11px] font-bold text-red-500 hover:text-red-600 flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3 h-3" />
                <span>{canceling ? "Cancelando..." : "Cancelar este QR Code"}</span>
              </button>
            </div>
          )}

          {!isPending && (
            <button
              type="button"
              onClick={onClose}
              className="w-full py-3 rounded-2xl bg-[#141519] text-white font-bold text-xs smooth-press cursor-pointer"
            >
              Fechar
            </button>
          )}
        </>
      )}
    </AnimatedModal>
  );
}
