"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Gift,
  Loader2,
  Sparkles,
  Stamp,
} from "lucide-react";
import { LinktreeSparklePattern } from "@/components/LinktreeSparklePattern";
import {
  LoyaltyCardSkeleton,
  LoyaltyCardVisual,
} from "@/components/LoyaltyCardVisual";
import { ConfettiBurst } from "@/components/ConfettiBurst";
import { useNavigationLoader } from "@/components/NavigationLoader";
import { CLIENT_LOYALTY_PHONE_STORAGE_KEY } from "@/lib/loyalty";

interface TokenInfoDTO {
  id: number;
  token: string;
  status: string;
  serviceName: string;
  expiresAt: string;
  redeemedAt: string | null;
  clientFirstName: string;
  maskedPhone: string;
}

interface CardDTO {
  clientName: string;
  phone?: string;
  maskedPhone: string;
  loyaltyStampsTotal: number;
  loyaltyCurrentStamps: number;
  freeMaintenancesAvailable: number;
  freeMaintenancesRedeemed: number;
}

interface StudioDTO {
  studioName: string;
  logoUrl: string;
  whatsapp: string;
}

function ResgatarFidelidadeFallback() {
  return (
    <div className="min-h-screen w-full bg-[#18181B] flex justify-center items-start sm:py-8 px-0 sm:px-4 font-sans">
      <main className="w-full max-w-[520px] min-h-screen sm:min-h-[760px] bg-[#FAF7F2] sm:rounded-2xl sm:border sm:border-[#C5A880]/40 px-5 pt-6 pb-12 flex flex-col items-center justify-center space-y-5">
        <div className="w-16 h-16 rounded-full bg-[#E8E2D9] animate-pulse" />
        <LoyaltyCardSkeleton />
      </main>
    </div>
  );
}

export default function ResgatarFidelidadePage() {
  return (
    <Suspense fallback={<ResgatarFidelidadeFallback />}>
      <ResgatarFidelidadeContent />
    </Suspense>
  );
}

function ResgatarFidelidadeContent() {
  const params = useParams();
  const router = useRouter();
  const { startNavigation } = useNavigationLoader();
  const navigate = (href: string) => {
    startNavigation();
    router.push(href);
  };

  const rawToken = Array.isArray(params?.token)
    ? params.token[0]
    : params?.token || "";

  const [loading, setLoading] = useState(Boolean(rawToken));
  const [submitting, setSubmitting] = useState(false);
  const [studio, setStudio] = useState<StudioDTO | null>(null);
  const [tokenInfo, setTokenInfo] = useState<TokenInfoDTO | null>(null);
  const [card, setCard] = useState<CardDTO | null>(null);
  const [errorMsg, setErrorMsg] = useState(
    rawToken ? "" : "QR Code inválido."
  );
  const [justRedeemed, setJustRedeemed] = useState(false);
  const [rewardsEarnedNow, setRewardsEarnedNow] = useState(0);
  const [confettiKey, setConfettiKey] = useState(0);

  useEffect(() => {
    if (!rawToken) return;

    let cancelled = false;
    fetch(`/api/loyalty?token=${encodeURIComponent(rawToken)}`, {
      cache: "no-store",
    })
      .then(async (res) => {
        const data = await res.json();
        if (cancelled) return;
        if (data.studio) setStudio(data.studio);
        if (!res.ok || !data.found) {
          setErrorMsg(data.error || "QR Code não encontrado ou inválido.");
          return;
        }
        setTokenInfo(data.tokenInfo);
        setCard(data.card);
      })
      .catch(() => {
        if (!cancelled) {
          setErrorMsg("Não foi possível validar o QR Code. Tente novamente.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [rawToken]);

  const handleConfirmStamp = async () => {
    if (!rawToken || submitting) return;
    setSubmitting(true);
    setErrorMsg("");
    try {
      const res = await fetch("/api/loyalty", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: rawToken }),
      });
      const data = await res.json();

      if (!res.ok) {
        setErrorMsg(data.error || "Não foi possível preencher o cartão.");
        if (data.card) {
          setCard(data.card);
          if (data.code === "already_redeemed") {
            setTokenInfo((prev) =>
              prev ? { ...prev, status: "resgatado" } : prev
            );
          }
        }
        return;
      }

      if (data.card) {
        setCard(data.card);
        if (data.card.phone) {
          try {
            window.localStorage.setItem(
              CLIENT_LOYALTY_PHONE_STORAGE_KEY,
              data.card.phone
            );
          } catch {
            // ignore storage errors
          }
        }
      }
      setRewardsEarnedNow(Number(data.rewardsEarned) || 0);
      setJustRedeemed(true);
      setConfettiKey((k) => k + 1);
      setTokenInfo((prev) =>
        prev ? { ...prev, status: "resgatado" } : prev
      );
    } catch {
      setErrorMsg("Erro de conexão ao registrar seu carimbo. Tente novamente.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[100lvh] w-full bg-[#18181B] bg-gradient-to-b from-[#18181B] via-[#1f1d1b] to-[#18181B] flex justify-center items-start sm:py-8 px-0 sm:px-4 font-sans text-[#18181B]">
      <ConfettiBurst burstKey={confettiKey} />
      <main className="w-full max-w-[520px] min-h-[100lvh] sm:min-h-[760px] bg-[#FAF7F2] sm:rounded-2xl sm:border sm:border-[#C5A880]/40 sm:shadow-[0_20px_60px_rgba(0,0,0,0.45)] px-5 pt-6 pb-12 flex flex-col relative overflow-x-clip">
        <LinktreeSparklePattern />

        <div className="relative z-10 flex-1 flex flex-col items-center justify-center space-y-5">
          {/* Studio Header */}
          <div className="flex flex-col items-center text-center space-y-2">
            <div className="w-16 h-16 rounded-full p-[2.5px] bg-gradient-to-tr from-[#C5A880] via-[#FCEEEF] to-[#C5A880] shadow-md">
              <div className="w-full h-full rounded-full overflow-hidden bg-[#18181B]">
                <img
                  src={studio?.logoUrl || "/isa.png"}
                  alt={studio?.studioName || "Estúdio"}
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
            <span className="text-xs font-extrabold uppercase tracking-[0.14em] text-[#18181B]">
              {studio?.studioName || "Isabele Lash"}
            </span>
          </div>

          {loading ? (
            <div className="w-full space-y-4">
              <div className="p-5 rounded-2xl bg-white border border-[#C5A880]/30 space-y-3 animate-pulse">
                <div className="h-5 w-32 mx-auto rounded-full bg-[#FCEEEF]" />
                <div className="h-5 w-40 mx-auto rounded-lg bg-[#E8E2D9]" />
                <div className="h-3 w-48 mx-auto rounded-full bg-[#F2ECE3]" />
                <div className="h-12 w-full rounded-2xl bg-[#E8E2D9]" />
              </div>
              <LoyaltyCardSkeleton compact />
            </div>
          ) : !tokenInfo ? (
            <div className="w-full p-6 rounded-2xl bg-white border border-red-200 text-center space-y-3">
              <AlertCircle className="w-10 h-10 mx-auto text-red-500" />
              <h1 className="text-base font-extrabold text-[#18181B]">
                QR Code Inválido
              </h1>
              <p className="text-xs text-[#57534E]">
                {errorMsg || "Este QR Code não foi encontrado."}
              </p>
              <button
                type="button"
                onClick={() => navigate("/fidelidade")}
                className="w-full py-3 rounded-xl bg-[#18181B] text-[#FAF7F2] text-xs font-extrabold cursor-pointer"
              >
                Consultar meu Cartão Fidelidade
              </button>
            </div>
          ) : justRedeemed && card ? (
            /* CELEBRATION AFTER STAMP */
            <div className="w-full space-y-5 animate-card">
              <div className="px-2 py-2 text-center space-y-2">
                <div className="flex justify-center">
                  {rewardsEarnedNow > 0 ? (
                    <Gift className="w-12 h-12 text-[#B48A5A]" />
                  ) : (
                    <div className="w-24 h-24 mx-auto flex items-center justify-center -my-3">
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        viewBox="0 0 512 512"
                        role="img"
                        aria-label="Carimbo preenchido com sucesso"
                        className="w-24 h-24"
                      >
                        <g transform="translate(256 256)">
                          <g>
                            <animateTransform
                              attributeName="transform"
                              type="scale"
                              dur="1s"
                              values="0 0; 1.1 1.1; 1 1; 1 1"
                              keyTimes="0; .2; .3; 1"
                              calcMode="spline"
                              keySplines=".2 0 .33 1; .2 0 .33 1; 0 0 1 1"
                              fill="freeze"
                            />
                            <circle r="150" fill="#22c55e" />
                          </g>

                          <g opacity="0">
                            <animate
                              attributeName="opacity"
                              begin=".233s"
                              dur=".4s"
                              values=".7; 0"
                              keyTimes="0; 1"
                              calcMode="spline"
                              keySplines=".2 0 .33 1"
                              fill="freeze"
                            />
                            <animateTransform
                              attributeName="transform"
                              type="scale"
                              begin=".233s"
                              dur=".4s"
                              values="1 1; 1.5 1.5"
                              keyTimes="0; 1"
                              calcMode="spline"
                              keySplines=".2 0 .33 1"
                              fill="freeze"
                            />
                            <circle
                              r="150"
                              fill="none"
                              stroke="#22c55e"
                              strokeWidth="8"
                            />
                          </g>

                          <g>
                            <animateTransform
                              attributeName="transform"
                              type="scale"
                              dur="1s"
                              values="1 1; 1 1; 1.12 1.12; 1 1; 1 1"
                              keyTimes="0; .433; .533; .667; 1"
                              calcMode="spline"
                              keySplines="0 0 1 1; .2 0 .33 1; .2 0 .33 1; 0 0 1 1"
                              fill="freeze"
                            />
                            <path
                              d="M-72 4 L-22 54 L78 -50"
                              fill="none"
                              stroke="#fff"
                              strokeWidth="30"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeDasharray="240"
                              strokeDashoffset="240"
                            >
                              <animate
                                attributeName="stroke-dashoffset"
                                begin=".2s"
                                dur=".3s"
                                from="240"
                                to="0"
                                calcMode="spline"
                                keySplines=".2 0 .33 1"
                                fill="freeze"
                              />
                            </path>
                          </g>
                        </g>
                      </svg>
                    </div>
                  )}
                </div>
                <h1 className="text-lg font-extrabold text-[#18181B]">
                  {rewardsEarnedNow > 0
                    ? "Parabéns! Procedimento Gratuito Liberado!"
                    : "Carimbo Preenchido com Sucesso!"}
                </h1>
                {tokenInfo.serviceName && (
                  <p className="text-xs font-bold text-[#18181B]/80">
                    {tokenInfo.serviceName}
                  </p>
                )}
                <p className="text-xs text-[#57534E] leading-relaxed max-w-[340px] mx-auto">
                  {rewardsEarnedNow > 0
                    ? "Você completou 5 atendimentos e desbloqueou 1 Procedimento Gratuito! Fale com a profissional para agendar seu prêmio."
                    : "Seu cartão fidelidade foi atualizado. Continue acumulando para ganhar seu procedimento gratuito!"}
                </p>
              </div>

              <LoyaltyCardVisual
                clientName={card.clientName}
                loyaltyStampsTotal={card.loyaltyStampsTotal}
                loyaltyCurrentStamps={card.loyaltyCurrentStamps}
                freeMaintenancesAvailable={card.freeMaintenancesAvailable}
                freeMaintenancesRedeemed={card.freeMaintenancesRedeemed}
                highlightNewestStamp
                onRedeemClick={
                  card.freeMaintenancesAvailable > 0
                    ? () => navigate("/agendar")
                    : undefined
                }
              />

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => navigate("/fidelidade")}
                  className="py-3.5 px-4 rounded-xl bg-[#18181B] text-[#FAF7F2] text-xs font-extrabold smooth-press cursor-pointer"
                >
                  Ver meu Cartão
                </button>
                <button
                  type="button"
                  onClick={() => navigate("/")}
                  className="py-3.5 px-4 rounded-xl bg-white border border-[#E5E0D8] text-[#18181B] text-xs font-bold smooth-press cursor-pointer"
                >
                  Ir para o Início
                </button>
              </div>
            </div>
          ) : tokenInfo.status === "pendente" ? (
            /* READY TO 1-TAP STAMP */
            <div className="w-full space-y-4 animate-card">
              <div className="p-5 rounded-2xl bg-white border border-[#C5A880]/40 shadow-sm text-center space-y-3">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FCEEEF] text-[11px] font-extrabold text-[#18181B]">
                  <Sparkles className="w-3.5 h-3.5 text-[#B48A5A]" />
                  <span>Carimbo Exclusivo</span>
                </div>

                <div className="space-y-1">
                  <h1 className="text-lg font-extrabold text-[#18181B]">
                    Olá, {tokenInfo.clientFirstName || "Cliente"}!
                  </h1>
                  <p className="text-xs font-semibold text-[#78716C]">
                    WhatsApp vinculado: {tokenInfo.maskedPhone}
                  </p>
                </div>

                {tokenInfo.serviceName && (
                  <p className="text-xs font-bold text-[#18181B]">
                    {tokenInfo.serviceName}
                  </p>
                )}

                {errorMsg && (
                  <p className="text-xs font-bold text-red-600 bg-red-50 border border-red-100 rounded-xl p-2.5">
                    {errorMsg}
                  </p>
                )}

                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleConfirmStamp}
                  className="w-full py-4 px-5 rounded-2xl bg-[#18181B] hover:bg-[#27272A] text-[#FAF7F2] border border-[#C5A880]/40 font-extrabold text-sm flex items-center justify-center gap-2 shadow-[0_8px_24px_rgba(24,24,27,0.2)] smooth-press cursor-pointer disabled:opacity-50"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin text-[#C5A880]" />
                  ) : (
                    <Stamp className="w-4 h-4 text-[#C5A880]" />
                  )}
                  <span>
                    {submitting
                      ? "Carimbando..."
                      : "Confirmar e Carimbar meu Cartão"}
                  </span>
                </button>
              </div>

              {card && (
                <LoyaltyCardVisual
                  clientName={card.clientName}
                  loyaltyStampsTotal={card.loyaltyStampsTotal}
                  loyaltyCurrentStamps={card.loyaltyCurrentStamps}
                  freeMaintenancesAvailable={card.freeMaintenancesAvailable}
                  freeMaintenancesRedeemed={card.freeMaintenancesRedeemed}
                  compact
                />
              )}
            </div>
          ) : (
            /* ALREADY REDEEMED / EXPIRED / CANCELED */
            <div className="w-full space-y-4 animate-card">
              {tokenInfo.status === "resgatado" ? (
                <div className="px-3.5 py-2.5 rounded-2xl bg-white/95 border border-[#E5E0D8] flex items-center gap-2.5 text-left shadow-[0_2px_10px_rgba(24,24,27,0.03)]">
                  <CheckCircle2 className="w-5 h-5 shrink-0 text-[#10B981]" />
                  <div className="min-w-0 leading-snug">
                    <h1 className="text-xs font-extrabold text-[#18181B]">
                      QR Code já utilizado
                    </h1>
                    <p className="text-[11px] text-[#57534E] truncate">
                      Carimbo aplicado para <b>{tokenInfo.clientFirstName}</b> (
                      {tokenInfo.maskedPhone}).
                    </p>
                  </div>
                </div>
              ) : (
                <div className="p-5 rounded-2xl bg-white border border-[#E5E0D8] text-center space-y-2.5">
                  {tokenInfo.status === "expirado" ? (
                    <>
                      <Clock className="w-10 h-10 mx-auto text-amber-500" />
                      <h1 className="text-base font-extrabold text-[#18181B]">
                        QR Code Expirado
                      </h1>
                      <p className="text-xs text-[#57534E]">
                        Este QR Code ultrapassou a validade de 7 dias. Peça um
                        novo código à profissional.
                      </p>
                    </>
                  ) : (
                    <>
                      <AlertCircle className="w-10 h-10 mx-auto text-red-500" />
                      <h1 className="text-base font-extrabold text-[#18181B]">
                        QR Code Cancelado
                      </h1>
                      <p className="text-xs text-[#57534E]">
                        Este QR Code foi cancelado pela profissional.
                      </p>
                    </>
                  )}
                </div>
              )}

              {card && (
                <LoyaltyCardVisual
                  clientName={card.clientName}
                  loyaltyStampsTotal={card.loyaltyStampsTotal}
                  loyaltyCurrentStamps={card.loyaltyCurrentStamps}
                  freeMaintenancesAvailable={card.freeMaintenancesAvailable}
                  freeMaintenancesRedeemed={card.freeMaintenancesRedeemed}
                  onRedeemClick={
                    card.freeMaintenancesAvailable > 0
                      ? () => navigate("/agendar")
                      : undefined
                  }
                />
              )}

              <button
                type="button"
                onClick={() => navigate("/fidelidade")}
                className="w-full py-4 px-5 rounded-2xl bg-[#18181B] hover:bg-[#27272A] text-[#FAF7F2] border border-[#C5A880]/35 text-sm sm:text-[15px] font-extrabold tracking-tight flex items-center justify-center gap-2 shadow-[0_8px_24px_rgba(24,24,27,0.2)] smooth-press cursor-pointer"
              >
                <Sparkles className="w-4 h-4 text-[#C5A880]" />
                <span>Abrir Meu Cartão Fidelidade</span>
              </button>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
