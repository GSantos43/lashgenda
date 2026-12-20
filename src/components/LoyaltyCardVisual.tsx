"use client";

import React from "react";
import { ArrowRight, Check, Gift, Sparkles } from "lucide-react";
import {
  LOYALTY_STAMPS_PER_REWARD,
  getCardVisualProgress,
} from "@/lib/loyalty";

export interface LoyaltyCardVisualProps {
  clientName?: string;
  loyaltyStampsTotal: number;
  loyaltyCurrentStamps: number;
  freeMaintenancesAvailable: number;
  freeMaintenancesRedeemed?: number;
  compact?: boolean;
  highlightNewestStamp?: boolean;
  onRedeemClick?: () => void;
}

export function LoyaltyCardVisual({
  clientName,
  loyaltyStampsTotal,
  loyaltyCurrentStamps,
  freeMaintenancesAvailable,
  freeMaintenancesRedeemed = 0,
  compact = false,
  highlightNewestStamp = false,
  onRedeemClick,
}: LoyaltyCardVisualProps) {
  const visual = getCardVisualProgress({
    loyaltyStampsTotal,
    loyaltyCurrentStamps,
    freeMaintenancesAvailable,
    freeMaintenancesRedeemed,
  });

  const stampSlots = Array.from(
    { length: LOYALTY_STAMPS_PER_REWARD },
    (_, i) => i + 1
  );
  const isRewardLit = freeMaintenancesAvailable > 0;

  return (
    <div
      className={`rounded-[24px] bg-gradient-to-br from-[#18181B] via-[#211E1B] to-[#18181B] text-[#FAF7F2] border border-[#C5A880]/35 shadow-[0_12px_32px_rgba(24,24,27,0.18)] relative overflow-hidden ${
        compact ? "p-4 space-y-3" : "p-5 space-y-4"
      }`}
    >
      {/* Subtle decorative glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-12 -right-12 w-36 h-36 rounded-full bg-[#C5A880]/15 blur-2xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-10 -left-10 w-32 h-32 rounded-full bg-[#FCEEEF]/10 blur-2xl"
      />

      {/* Header */}
      <div className="relative z-10 space-y-2.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#C5A880] shrink-0" />
              <span className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#C5A880]">
                Cartão Fidelidade
              </span>
            </div>
            {clientName && (
              <p
                className={`${
                  compact ? "text-sm" : "text-[15px] sm:text-base"
                } font-extrabold text-[#FAF7F2] truncate mt-0.5`}
              >
                {clientName}
              </p>
            )}
          </div>

          <div className="shrink-0 text-right">
            <span className="inline-flex items-baseline gap-0.5 px-3 py-1 rounded-full bg-white/10 border border-[#C5A880]/35 text-xs font-extrabold text-[#FAF7F2]">
              <span>{visual.filledSlots}</span>
              <span className="text-[#FAF7F2]/50">/{visual.totalSlots}</span>
            </span>
          </div>
        </div>

        <p
          className={`font-semibold text-[#FAF7F2]/90 leading-snug whitespace-nowrap tracking-[-0.01em] ${
            compact
              ? "text-[clamp(11px,3.1vw,13px)]"
              : "text-[clamp(12px,3.4vw,14px)]"
          }`}
        >
          A cada{" "}
          <strong className="font-extrabold text-[#FAF7F2]">
            {LOYALTY_STAMPS_PER_REWARD} atendimentos
          </strong>
          , 1 procedimento{" "}
          <strong className="font-black uppercase tracking-[0.04em] text-[#E5CCA2]">
            GRÁTIS
          </strong>
        </p>
      </div>

      {/* 6 Visual Cells (5 paid stamp slots + 6th GRÁTIS reward slot) — 2 rows of 3 */}
      <div
        className={`relative z-10 grid grid-cols-3 ${
          compact ? "gap-2" : "gap-2.5 sm:gap-3"
        }`}
      >
        {stampSlots.map((slotNumber) => {
          const isFilled = slotNumber <= visual.filledSlots;
          const isNewest =
            highlightNewestStamp && isFilled && slotNumber === visual.filledSlots;

          return (
            <div
              key={slotNumber}
              style={isFilled ? { color: "#14532D" } : undefined}
              className={`${
                compact ? "h-[58px]" : "h-[68px] sm:h-[76px]"
              } rounded-2xl flex flex-col items-center justify-center gap-1 transition-all ${
                isFilled
                  ? "bg-[#D8F3DC] text-[#14532D] shadow-[0_4px_14px_rgba(216,243,220,0.16)]"
                  : "bg-white/[0.045] border border-dashed border-white/20 text-white/45"
              } ${isNewest ? "ring-2 ring-[#C5A880] scale-[1.03]" : ""}`}
            >
              {isFilled ? (
                <Check
                  className={
                    compact
                      ? "w-5 h-5 stroke-[2.8]"
                      : "w-6 h-6 stroke-[2.8]"
                  }
                />
              ) : (
                <span
                  className={
                    compact
                      ? "text-xs font-bold"
                      : "text-sm sm:text-base font-bold"
                  }
                >
                  {slotNumber}
                </span>
              )}
            </div>
          );
        })}

        {/* 6th Slot: Dedicated GRÁTIS Reward Card — lights up on 5th stamp with black text & white flash sweep */}
        <div
          style={isRewardLit ? { color: "#111111" } : undefined}
          onClick={isRewardLit && onRedeemClick ? onRedeemClick : undefined}
          role={isRewardLit && onRedeemClick ? "button" : undefined}
          tabIndex={isRewardLit && onRedeemClick ? 0 : undefined}
          onKeyDown={
            isRewardLit && onRedeemClick
              ? (e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onRedeemClick();
                  }
                }
              : undefined
          }
          className={`${
            compact ? "h-[58px]" : "h-[68px] sm:h-[76px]"
          } rounded-2xl flex flex-col items-center justify-center gap-1 transition-all relative overflow-hidden ${
            isRewardLit
              ? `bg-gradient-to-br from-[#F4DFB4] via-[#DFC086] to-[#C5A880] text-[#111111] shadow-[0_2px_8px_rgba(197,168,128,0.18)] ring-1 ring-[#F6E4BE]/30 ${
                  onRedeemClick
                    ? "cursor-pointer hover:scale-[1.03] active:scale-[0.98]"
                    : ""
                }`
              : "bg-gradient-to-br from-[#C5A880]/15 via-[#C5A880]/8 to-transparent border border-dashed border-[#C5A880]/70 text-[#E5CCA2]"
          }`}
        >
          {isRewardLit && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden"
            >
              <span className="loyalty-flash-sweep absolute inset-y-0 left-0 w-[28%]" />
            </span>
          )}
          <Gift
            className={`relative z-10 ${compact ? "w-4 h-4" : "w-5 h-5"} ${
              isRewardLit ? "stroke-[2.4]" : ""
            }`}
          />
          <span className="relative z-10 text-[9px] sm:text-[10px] font-black uppercase tracking-[0.1em] leading-none">
            GRÁTIS
          </span>
        </div>
      </div>

      {/* Redeem Action Button */}
      {freeMaintenancesAvailable > 0 && onRedeemClick && (
        <button
          type="button"
          onClick={onRedeemClick}
          style={{ color: "#111111" }}
          className="relative z-10 w-full py-3 px-4 rounded-xl bg-gradient-to-r from-[#F4DFB4] via-[#DFC086] to-[#C5A880] text-[#111111] font-extrabold text-xs sm:text-[13px] flex items-center justify-center gap-2 shadow-sm smooth-press cursor-pointer overflow-hidden"
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 overflow-hidden"
          >
            <span className="loyalty-flash-sweep absolute inset-y-0 left-0 w-[28%]" />
          </span>
          <Gift className="w-4 h-4 relative z-10 stroke-[2.4]" />
          <span className="relative z-10">
            {freeMaintenancesAvailable === 1
              ? "Resgatar Procedimento Grátis"
              : `Resgatar Procedimento Grátis (${freeMaintenancesAvailable})`}
          </span>
          <ArrowRight className="w-4 h-4 relative z-10 stroke-[2.4]" />
        </button>
      )}

      {/* Footer status */}
      <div
        className={`relative z-10 flex items-center justify-between gap-2 text-xs text-[#FAF7F2]/75 border-t border-white/10 ${
          compact ? "pt-2.5" : "pt-3"
        }`}
      >
        <span>
          {visual.isCardFullHighlight
            ? "Prêmio pronto para resgate"
            : visual.remainingForNextReward === 1
            ? "Falta apenas 1 carimbo para ganhar!"
            : `Faltam ${visual.remainingForNextReward} carimbos para o próximo gratuito`}
        </span>
        <span className="shrink-0 font-semibold text-[#C5A880]">
          {loyaltyStampsTotal} {loyaltyStampsTotal === 1 ? "selo" : "selos"}
        </span>
      </div>
    </div>
  );
}

export function LoyaltyCardSkeleton({
  compact = false,
  showActions = false,
}: {
  compact?: boolean;
  showActions?: boolean;
}) {
  return (
    <div className="w-full space-y-4 animate-pulse">
      <div
        className={`rounded-[24px] bg-gradient-to-br from-[#18181B] via-[#211E1B] to-[#18181B] border border-[#C5A880]/30 shadow-[0_12px_32px_rgba(24,24,27,0.16)] relative overflow-hidden ${
          compact ? "p-4 space-y-3" : "p-5 space-y-4"
        }`}
      >
        {/* Header skeleton */}
        <div className="space-y-2.5">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-2 flex-1">
              <div className="h-2.5 w-28 rounded-full bg-[#C5A880]/30" />
              <div className="h-4 w-44 rounded-lg bg-white/15" />
            </div>
            <div className="h-6 w-12 rounded-full bg-white/10 border border-[#C5A880]/25 shrink-0" />
          </div>
          <div className="h-3.5 w-56 rounded-full bg-white/10" />
        </div>

        {/* 6 Slots skeleton — 2 rows of 3 */}
        <div
          className={`grid grid-cols-3 ${
            compact ? "gap-2" : "gap-2.5 sm:gap-3"
          }`}
        >
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className={`${
                compact ? "h-[58px]" : "h-[68px] sm:h-[76px]"
              } rounded-2xl ${
                idx === 5
                  ? "bg-[#C5A880]/15 border border-dashed border-[#C5A880]/40"
                  : "bg-white/[0.07] border border-white/10"
              }`}
            />
          ))}
        </div>

        {/* Footer skeleton */}
        <div
          className={`flex items-center justify-between gap-2 border-t border-white/10 ${
            compact ? "pt-2.5" : "pt-3"
          }`}
        >
          <div className="h-3 w-40 rounded-full bg-white/10" />
          <div className="h-3 w-12 rounded-full bg-[#C5A880]/25" />
        </div>
      </div>

      {showActions && (
        <div className="space-y-2.5">
          <div className="h-12 w-full rounded-2xl bg-[#E8E2D9]" />
          <div className="p-4 rounded-2xl bg-white/80 border border-[#C5A880]/20 space-y-2.5">
            <div className="h-2.5 w-28 rounded-full bg-[#E8E2D9]" />
            <div className="h-11 rounded-xl bg-[#F4EFE7]" />
            <div className="h-11 rounded-xl bg-[#F4EFE7]" />
          </div>
        </div>
      )}
    </div>
  );
}
