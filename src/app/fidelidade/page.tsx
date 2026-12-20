"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Calendar,
  ChevronLeft,
  Gift,
  Loader2,
  Search,
  Sparkles,
} from "lucide-react";
import { LinktreeSparklePattern } from "@/components/LinktreeSparklePattern";
import {
  LoyaltyCardSkeleton,
  LoyaltyCardVisual,
} from "@/components/LoyaltyCardVisual";
import { useNavigationLoader } from "@/components/NavigationLoader";
import {
  CLIENT_LOYALTY_PHONE_STORAGE_KEY,
  formatClientPhoneBR,
  normalizeClientPhone,
} from "@/lib/loyalty";

interface LoyaltyEventDTO {
  id: number;
  type: string;
  deltaStamps: number;
  deltaRewards: number;
  serviceName: string;
  note: string;
  createdAt: string;
}

interface LoyaltyCardDTO {
  clientName: string;
  firstName: string;
  phone: string;
  maskedPhone: string;
  loyaltyStampsTotal: number;
  loyaltyCurrentStamps: number;
  freeMaintenancesAvailable: number;
  freeMaintenancesRedeemed: number;
  stampsPerReward: number;
  filledSlots: number;
  totalSlots: number;
  remainingForNextReward: number;
  isCardFullHighlight: boolean;
  events: LoyaltyEventDTO[];
}

interface StudioInfoDTO {
  studioName: string;
  logoUrl: string;
  whatsapp: string;
}

export default function FidelidadePage() {
  const router = useRouter();
  const { startNavigation } = useNavigationLoader();
  const navigate = (href: string) => {
    startNavigation();
    router.push(href);
  };

  const [phoneInput, setPhoneInput] = useState("");
  const [studio, setStudio] = useState<StudioInfoDTO | null>(null);
  const [card, setCard] = useState<LoyaltyCardDTO | null>(null);
  const [searched, setSearched] = useState(false);
  const [initializing, setInitializing] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const fetchCardByPhone = async (rawPhone: string, persist = true) => {
    const normalized = normalizeClientPhone(rawPhone);
    if (normalized.length < 10 || normalized.length > 11) {
      setError("Informe seu WhatsApp com DDD (10 ou 11 dígitos).");
      return;
    }

    setLoading(true);
    setError("");
    try {
      const res = await fetch(
        `/api/loyalty?phone=${encodeURIComponent(normalized)}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (data.studio) setStudio(data.studio);

      if (!res.ok) {
        setError(data.error || "Não foi possível consultar seu cartão.");
        return;
      }

      setSearched(true);
      setCard(data.found ? data.card : null);

      if (persist) {
        try {
          window.localStorage.setItem(
            CLIENT_LOYALTY_PHONE_STORAGE_KEY,
            normalized
          );
        } catch {
          // ignore storage errors
        }
      }
    } catch {
      setError("Erro de conexão ao consultar o cartão fidelidade.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        let savedPhone = "";
        try {
          savedPhone =
            window.localStorage.getItem(CLIENT_LOYALTY_PHONE_STORAGE_KEY) || "";
        } catch {
          // ignore storage errors
        }

        if (savedPhone && savedPhone.length >= 10) {
          const res = await fetch(
            `/api/loyalty?phone=${encodeURIComponent(savedPhone)}`,
            { cache: "no-store" }
          ).catch(() => null);
          if (cancelled || !res) return;
          const data = await res.json().catch(() => null);
          if (cancelled || !data) return;
          setPhoneInput(formatClientPhoneBR(savedPhone));
          if (data.studio) setStudio(data.studio);
          if (res.ok) {
            setSearched(true);
            setCard(data.found ? data.card : null);
          }
          return;
        }

        const res = await fetch("/api/loyalty", { cache: "no-store" }).catch(
          () => null
        );
        if (cancelled || !res || !res.ok) return;
        const d = await res.json().catch(() => null);
        if (!cancelled && d?.studio) setStudio(d.studio);
      } finally {
        if (!cancelled) setInitializing(false);
      }
    }

    init();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    fetchCardByPhone(phoneInput, true);
  };

  const handleStartRedeem = () => {
    navigate("/agendar");
  };

  const openWhatsappRedeem = () => {
    const rawStudioPhone = (studio?.whatsapp || "5577988350460").replace(
      /\D/g,
      ""
    );
    const full = rawStudioPhone.startsWith("55")
      ? rawStudioPhone
      : `55${rawStudioPhone}`;
    const text = `Olá! Completei meu Cartão Fidelidade e tenho ${
      card?.freeMaintenancesAvailable || 1
    } Procedimento Gratuito disponível. Gostaria de agendar! ✨`;
    window.open(
      `https://api.whatsapp.com/send?phone=${full}&text=${encodeURIComponent(text)}`,
      "_blank",
      "noopener,noreferrer"
    );
  };

  return (
    <div className="min-h-[100lvh] w-full bg-[#18181B] bg-gradient-to-b from-[#18181B] via-[#1f1d1b] to-[#18181B] flex justify-center items-start sm:py-8 px-0 sm:px-4 font-sans text-[#18181B]">
      <main className="w-full max-w-[520px] min-h-[100lvh] sm:min-h-[780px] bg-[#FAF7F2] sm:rounded-2xl sm:border sm:border-[#C5A880]/40 sm:shadow-[0_20px_60px_rgba(0,0,0,0.45)] px-5 pt-5 pb-12 flex flex-col relative overflow-x-clip">
        <LinktreeSparklePattern />

        <div className="relative z-10 flex-1 flex flex-col space-y-5">
          {/* Top Bar */}
          <header className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => navigate("/")}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/80 hover:bg-white border border-[#C5A880]/30 text-xs font-bold text-[#18181B] smooth-press cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Início</span>
            </button>

            <div className="flex items-center gap-2 min-w-0">
              {studio?.logoUrl ? (
                <img
                  src={studio.logoUrl}
                  alt={studio.studioName}
                  className="w-7 h-7 rounded-full object-cover border border-[#C5A880]"
                />
              ) : (
                <div className="w-7 h-7 rounded-full bg-[#E8E2D9] animate-pulse shrink-0" />
              )}
              <span className="text-xs font-extrabold uppercase tracking-[0.1em] text-[#18181B] truncate">
                {studio?.studioName || "Isabele Lash"}
              </span>
            </div>
          </header>

          {/* Hero Title */}
          <div className="text-center space-y-1.5 pt-1">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FCEEEF] border border-[#C5A880]/35 text-[11px] font-extrabold text-[#18181B]">
              <Sparkles className="w-3.5 h-3.5 text-[#B48A5A]" />
              <span>Clube de Fidelidade</span>
            </div>
            <h1 className="text-xl font-extrabold text-[#18181B]">
              Meu Cartão Fidelidade
            </h1>
            <p className="text-sm text-[#57534E] max-w-[380px] mx-auto leading-relaxed">
              Escaneie o QR Code ao final de cada atendimento. A cada{" "}
              <b>5 carimbos</b>, você ganha <b>1 procedimento gratuito</b>!
            </p>
          </div>

          {/* Lookup Form */}
          <form
            onSubmit={handleSubmit}
            className="p-4 rounded-2xl bg-white/90 border border-[#C5A880]/30 shadow-xs space-y-3"
          >
            <label className="block text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#57534E]">
              Consultar pelo seu WhatsApp
            </label>
            <div className="flex gap-2">
              <input
                type="tel"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="Digite seu número..."
                className="flex-1 min-w-0 bg-[#FAF7F2] border border-[#E5E0D8] rounded-xl px-3.5 py-3 text-sm font-semibold text-[#18181B] focus:outline-none focus:border-[#18181B]"
              />
              <button
                type="submit"
                disabled={loading}
                className="px-4 py-3 rounded-xl bg-[#18181B] hover:bg-[#27272A] text-[#FAF7F2] text-xs font-extrabold flex items-center justify-center gap-1.5 smooth-press cursor-pointer shrink-0 disabled:opacity-50"
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Search className="w-4 h-4" />
                )}
                <span>Consultar</span>
              </button>
            </div>
            {error && (
              <p className="text-xs font-bold text-red-600">{error}</p>
            )}
          </form>

          {/* Loading Skeleton */}
          {(loading || initializing) && (
            <LoyaltyCardSkeleton showActions />
          )}

          {/* Card Result */}
          {!loading && !initializing && card && (
            <div className="space-y-4 animate-card">
              <LoyaltyCardVisual
                clientName={card.clientName}
                loyaltyStampsTotal={card.loyaltyStampsTotal}
                loyaltyCurrentStamps={card.loyaltyCurrentStamps}
                freeMaintenancesAvailable={card.freeMaintenancesAvailable}
                freeMaintenancesRedeemed={card.freeMaintenancesRedeemed}
                onRedeemClick={
                  card.freeMaintenancesAvailable > 0
                    ? handleStartRedeem
                    : undefined
                }
              />

              {/* CTAs */}
              <div className="space-y-2.5">
                {card.freeMaintenancesAvailable > 0 && (
                  <button
                    type="button"
                    onClick={openWhatsappRedeem}
                    className="w-full py-3.5 px-5 rounded-2xl bg-[#059669] hover:bg-[#047857] text-white font-extrabold text-xs flex items-center justify-center gap-2 shadow-[0_8px_20px_rgba(5,150,105,0.28)] smooth-press cursor-pointer"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="w-4 h-4 text-white shrink-0"
                    >
                      <path d="M3 21l1.65-3.8a9 9 0 1 1 3.4 2.9L3 21" />
                      <path d="M9 10a.5.5 0 0 0 1 0V9a.5.5 0 0 0-1 0v1a5 5 0 0 0 5 5h1a.5.5 0 0 0 0-1h-1a.5.5 0 0 0 0 1" />
                    </svg>
                    <span>Tirar dúvida no WhatsApp</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => navigate("/agendar")}
                  className="w-full py-3.5 px-4 rounded-2xl bg-[#18181B] hover:bg-[#27272A] text-[#FAF7F2] font-extrabold text-xs flex items-center justify-center gap-2 shadow-[0_6px_16px_rgba(24,24,27,0.16)] smooth-press cursor-pointer"
                >
                  <Calendar className="w-4 h-4 shrink-0" />
                  <span>Agendar Horário</span>
                </button>
              </div>
            </div>
          )}

          {/* Not Found Empty State */}
          {searched && !card && !loading && !initializing && (
            <div className="p-6 rounded-2xl bg-white/90 border border-[#C5A880]/30 text-center space-y-3 animate-card">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-[#FCEEEF] text-[#18181B] flex items-center justify-center">
                <Gift className="w-6 h-6 text-[#B48A5A]" />
              </div>
              <h2 className="text-sm font-extrabold text-[#18181B]">
                Nenhum cartão encontrado ainda
              </h2>
              <p className="text-xs text-[#57534E] leading-relaxed">
                Ainda não há registros para este WhatsApp. Agende seu horário e,
                ao concluir o atendimento, escaneie o QR Code da profissional
                para ganhar seu primeiro carimbo!
              </p>
              <button
                type="button"
                onClick={() => navigate("/agendar")}
                className="w-full py-3 rounded-xl bg-[#18181B] text-[#FAF7F2] font-extrabold text-xs smooth-press cursor-pointer"
              >
                Agendar Meu Horário
              </button>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
