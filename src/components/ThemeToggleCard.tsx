"use client";

import React from "react";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "@/components/ThemeProvider";

interface ThemeToggleCardProps {
  animationDelay?: string;
}

export function ThemeToggleCard({
  animationDelay = "60ms",
}: ThemeToggleCardProps) {
  const { isDark, toggleTheme } = useTheme();

  return (
    <section
      className="p-4 rounded-[24px] bg-white border border-[#EFECE6] shadow-[0_2px_12px_rgba(0,0,0,0.02)] flex items-center justify-between gap-3 animate-card smooth-card"
      style={{ animationDelay }}
    >
      <div className="flex items-center gap-3 min-w-0">
        <div
          className={`w-10 h-10 rounded-2xl border flex items-center justify-center shrink-0 transition-colors duration-200 ${
            isDark
              ? "bg-[#2F2126] border-[#553942] text-[#C5A880]"
              : "bg-[#F4F1EC] border-[#E5E0D8] text-[#111111]"
          }`}
        >
          {isDark ? (
            <Moon className="w-[18px] h-[18px] stroke-[2.2]" />
          ) : (
            <Sun className="w-[18px] h-[18px] stroke-[2.2]" />
          )}
        </div>

        <div className="min-w-0">
          <h3 className="text-sm font-extrabold text-[#111111] leading-tight">
            Tema Escuro
          </h3>
          <p className="text-[11px] font-medium text-[#78716C] truncate mt-0.5">
            {isDark
              ? "Ativado • Salvo neste dispositivo"
              : "Desativado • Tema claro padrão"}
          </p>
        </div>
      </div>

      <button
        type="button"
        role="switch"
        aria-checked={isDark}
        aria-label={isDark ? "Desativar tema escuro" : "Ativar tema escuro"}
        onClick={toggleTheme}
        className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors duration-250 ease-out smooth-press cursor-pointer ${
          isDark
            ? "bg-[#C5A880] border-[#C5A880]"
            : "bg-[#E5E0D8] border-[#D6CFC5]"
        }`}
      >
        <span
          aria-hidden="true"
          className={`inline-flex h-5 w-5 items-center justify-center rounded-full shadow-sm transition-transform duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            isDark
              ? "translate-x-[23px] bg-[#141519] dark:bg-[#141519] text-[#C5A880]"
              : "translate-x-[3px] bg-white dark:bg-[#F4F0EA] text-[#78716C]"
          }`}
        >
          {isDark ? (
            <Moon className="w-3 h-3 stroke-[2.4]" />
          ) : (
            <Sun className="w-3 h-3 stroke-[2.4]" />
          )}
        </span>
      </button>
    </section>
  );
}
