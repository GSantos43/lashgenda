"use client";

import React, { useMemo, useState } from "react";
import {
  addDays,
  addMonths,
  endOfMonth,
  endOfWeek,
  format,
  isBefore,
  isSameDay,
  isSameMonth,
  startOfDay,
  startOfMonth,
  startOfWeek,
  subMonths,
} from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  Calendar as CalendarIcon,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  X,
} from "lucide-react";
import { AnimatedModal } from "@/components/AnimatedModal";

interface DatePickerProps {
  value: string; // YYYY-MM-DD
  onChange: (newDate: string) => void;
  minDate?: string; // YYYY-MM-DD
  label?: string; // Custom trigger text override
  variant?: "banner" | "pill" | "input" | "compact";
  title?: string;
  blockedDates?: string[]; // Optional YYYY-MM-DD dates to highlight as blocked (still selectable, e.g. admin)
  disabledDates?: string[]; // Optional YYYY-MM-DD dates that are unavailable/unselectable
  disabledWeekdays?: number[]; // Optional weekdays (0=Sun..6=Sat) that are unavailable/unselectable
}

const WEEKDAY_LABELS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

function parseLocalYYYYMMDD(dateStr: string): Date {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return new Date();
  }
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0);
}

function formatToYYYYMMDD(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatDisplayBR(dateStr: string): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return "Escolher a data";
  return dateStr.split("-").reverse().join("/");
}

export function DatePicker({
  value,
  onChange,
  minDate,
  label,
  variant = "input",
  title = "Selecione uma data",
  blockedDates,
  disabledDates,
  disabledWeekdays,
}: DatePickerProps) {
  const [open, setOpen] = useState(false);

  const blockedDatesSet = useMemo(
    () => new Set(blockedDates || []),
    [blockedDates]
  );

  const disabledDatesSet = useMemo(
    () => new Set(disabledDates || []),
    [disabledDates]
  );

  const disabledWeekdaysSet = useMemo(
    () => new Set(disabledWeekdays || []),
    [disabledWeekdays]
  );

  const hasValidValue = Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value));
  const selectedDateObj = hasValidValue ? parseLocalYYYYMMDD(value) : undefined;
  const [month, setMonth] = useState<Date>(() =>
    hasValidValue ? startOfMonth(parseLocalYYYYMMDD(value)) : startOfMonth(new Date())
  );

  const todayObj = useMemo(() => startOfDay(new Date()), []);
  const minDateObj = useMemo(
    () => (minDate && /^\d{4}-\d{2}-\d{2}$/.test(minDate) ? startOfDay(parseLocalYYYYMMDD(minDate)) : undefined),
    [minDate]
  );

  const calendarDays = useMemo(() => {
    const monthStart = startOfMonth(month);
    const monthEnd = endOfMonth(monthStart);
    const gridStart = startOfWeek(monthStart, { weekStartsOn: 0 });
    const gridEnd = endOfWeek(monthEnd, { weekStartsOn: 0 });

    const days: Date[] = [];
    let curr = gridStart;
    while (curr <= gridEnd) {
      days.push(curr);
      curr = addDays(curr, 1);
    }
    return days;
  }, [month]);

  const handleOpen = () => {
    setMonth(
      hasValidValue
        ? startOfMonth(parseLocalYYYYMMDD(value))
        : startOfMonth(new Date())
    );
    setOpen(true);
  };

  const isDayDisabled = (day: Date): boolean => {
    if (minDateObj && isBefore(startOfDay(day), minDateObj)) return true;
    const dateKey = formatToYYYYMMDD(day);
    if (disabledDatesSet.has(dateKey)) return true;
    if (disabledWeekdaysSet.has(day.getDay())) return true;
    return false;
  };

  const getQuickOffsetDate = (offsetDays: number): Date => {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    return d;
  };

  const handleSelectDay = (day: Date) => {
    if (isDayDisabled(day)) return;
    const formatted = formatToYYYYMMDD(day);
    onChange(formatted);
    setOpen(false);
  };

  const selectQuickOffset = (offsetDays: number) => {
    const d = getQuickOffsetDate(offsetDays);
    if (isDayDisabled(d)) return;
    const formatted = formatToYYYYMMDD(d);
    if (minDate && formatted < minDate) return;
    setMonth(startOfMonth(d));
    onChange(formatted);
    setOpen(false);
  };

  const monthLabel = format(month, "MMMM yyyy", { locale: ptBR });
  const capitalizedMonthLabel =
    monthLabel.charAt(0).toUpperCase() + monthLabel.slice(1);

  return (
    <>
      {variant === "banner" && (
        <button
          type="button"
          onClick={handleOpen}
          className={`w-full py-3.5 px-4 rounded-[18px] font-extrabold text-[15px] flex items-center justify-between gap-2.5 smooth-press cursor-pointer transition ${
            hasValidValue
              ? "bg-[#09090B] hover:bg-zinc-800 text-white shadow-sm"
              : "bg-[#F3EFEA] hover:bg-[#EBE5DE] text-[#111111]"
          }`}
        >
          <span className="flex items-center gap-2.5 mx-auto">
            <CalendarIcon
              className={`w-4 h-4 stroke-[2.2] ${
                hasValidValue
                  ? "text-white dark:text-[#141519]"
                  : "text-[#111111]"
              }`}
            />
            <span>{label || formatDisplayBR(value)}</span>
            <ChevronDown
              className={`w-4 h-4 stroke-[2.2] ${
                hasValidValue
                  ? "text-white/80 dark:text-[#141519]/75"
                  : "text-[#78716C]"
              }`}
            />
          </span>
        </button>
      )}

      {variant === "pill" && (
        <button
          type="button"
          onClick={handleOpen}
          className="px-3.5 py-2 rounded-full bg-white border border-[#E5E0D8] shadow-2xs text-[12px] font-bold text-[#111111] flex items-center gap-1.5 hover:bg-[#F4F1EC] smooth-press cursor-pointer transition"
        >
          <CalendarIcon className="w-3.5 h-3.5 text-[#78716C]" />
          <span>{label || formatDisplayBR(value)}</span>
          <ChevronDown className="w-3.5 h-3.5 text-[#78716C]" />
        </button>
      )}

      {variant === "compact" && (
        <button
          type="button"
          onClick={handleOpen}
          className="bg-[#FAF8F5] hover:bg-[#F3EFEA] border border-[#E5E0D8] rounded-xl px-3 py-2 text-xs font-bold text-[#111111] flex items-center gap-2 smooth-press cursor-pointer transition"
        >
          <CalendarIcon className="w-3.5 h-3.5 text-[#78716C]" />
          <span>{label || formatDisplayBR(value)}</span>
          <ChevronDown className="w-3.5 h-3.5 text-[#78716C]" />
        </button>
      )}

      {variant === "input" && (
        <button
          type="button"
          onClick={handleOpen}
          className="w-full bg-[#FAF8F5] hover:bg-[#F3EFEA] border border-[#E5E0D8] rounded-xl p-2.5 text-xs font-bold text-[#111111] flex items-center justify-between gap-2 smooth-press cursor-pointer transition"
        >
          <span className="flex items-center gap-2 truncate">
            <CalendarIcon className="w-3.5 h-3.5 text-[#78716C] shrink-0" />
            <span>{label || formatDisplayBR(value)}</span>
          </span>
          <ChevronDown className="w-3.5 h-3.5 text-[#78716C] shrink-0" />
        </button>
      )}

      <AnimatedModal
        open={open}
        onClose={() => setOpen(false)}
        maxWidthClass="max-w-[360px]"
        roundedClass="rounded-[28px]"
        paddingClass="p-5"
        centerOnMobile
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-[#F2EFE9]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-[#EADCE0] flex items-center justify-center text-[#111111] shrink-0">
              <CalendarIcon className="w-4 h-4 stroke-[2.2]" />
            </div>
            <div>
              <h3 className="text-[15px] font-extrabold text-[#111111] leading-tight">
                {title}
              </h3>
              <p className="text-[11px] font-semibold text-[#78716C]">
                {hasValidValue
                  ? `Selecionado: ${formatDisplayBR(value)}`
                  : "Toque em um dia abaixo"}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Fechar calendário"
            className="w-8 h-8 rounded-full bg-[#F4F1EC] hover:bg-[#E7E2DA] flex items-center justify-center text-[#111111] smooth-press cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Quick Presets */}
        <div className="grid grid-cols-3 gap-2">
          {[
            { offset: 0, label: "Hoje" },
            { offset: 1, label: "Amanhã" },
            { offset: 7, label: "+7 dias" },
          ].map((preset) => {
            const presetDisabled = isDayDisabled(
              getQuickOffsetDate(preset.offset)
            );
            return (
              <button
                key={preset.label}
                type="button"
                disabled={presetDisabled}
                onClick={() => selectQuickOffset(preset.offset)}
                className={`py-2 px-3 rounded-xl bg-[#F4F1EC] text-[#111111] text-[11px] font-extrabold transition ${
                  presetDisabled
                    ? "opacity-40 cursor-not-allowed"
                    : "hover:bg-[#EADCE0] smooth-press cursor-pointer"
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        {/* Custom Month Navigation Header + Calendar Grid */}
        <div className="bg-[#FAF8F5] rounded-[22px] p-3.5 border border-[#EFECE6] space-y-2.5">
          <div className="flex items-center justify-between px-1 pb-1">
            <button
              type="button"
              onClick={() => setMonth((m) => startOfMonth(subMonths(m, 1)))}
              aria-label="Mês anterior"
              className="w-8 h-8 rounded-xl bg-white border border-[#E5E0D8] hover:bg-[#F3EFEA] flex items-center justify-center text-[#111111] smooth-press cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4 stroke-[2.2]" />
            </button>

            <span className="text-[13px] font-extrabold text-[#111111] tracking-tight">
              {capitalizedMonthLabel}
            </span>

            <button
              type="button"
              onClick={() => setMonth((m) => startOfMonth(addMonths(m, 1)))}
              aria-label="Próximo mês"
              className="w-8 h-8 rounded-xl bg-white border border-[#E5E0D8] hover:bg-[#F3EFEA] flex items-center justify-center text-[#111111] smooth-press cursor-pointer"
            >
              <ChevronRight className="w-4 h-4 stroke-[2.2]" />
            </button>
          </div>

          {/* Weekday Headers */}
          <div className="grid grid-cols-7 gap-1 text-center">
            {WEEKDAY_LABELS.map((wd) => (
              <div
                key={wd}
                className="text-[11px] font-bold text-[#78716C] py-1 select-none"
              >
                {wd}
              </div>
            ))}
          </div>

          {/* Days Grid */}
          <div className="grid grid-cols-7 gap-1">
            {calendarDays.map((day) => {
              const dateKey = formatToYYYYMMDD(day);
              const isCurrentMonth = isSameMonth(day, month);
              const isSelected = Boolean(
                selectedDateObj && isSameDay(day, selectedDateObj)
              );
              const isToday = isSameDay(day, todayObj);
              const isUnavailableBlocked =
                disabledDatesSet.has(dateKey) ||
                disabledWeekdaysSet.has(day.getDay());
              const isDisabled = Boolean(
                (minDateObj && isBefore(startOfDay(day), minDateObj)) ||
                  isUnavailableBlocked
              );
              const isBlocked = blockedDatesSet.has(dateKey);

              return (
                <button
                  key={dateKey}
                  type="button"
                  disabled={isDisabled}
                  aria-disabled={isDisabled || undefined}
                  onClick={() => handleSelectDay(day)}
                  title={
                    isUnavailableBlocked
                      ? "Dia indisponível"
                      : isBlocked
                      ? "Dia com bloqueio"
                      : undefined
                  }
                  className={`relative h-10 w-full rounded-[12px] text-[13px] flex items-center justify-center transition ${
                    isDisabled
                      ? "text-[#B8B2A9] opacity-40 cursor-not-allowed"
                      : isSelected
                      ? "bg-[#111111] text-white font-extrabold shadow-sm smooth-press cursor-pointer"
                      : isBlocked && isCurrentMonth
                      ? "bg-red-50 text-red-700 font-extrabold hover:bg-red-100 smooth-press cursor-pointer"
                      : isToday
                      ? "bg-[#EADCE0]/60 text-[#9D5C6D] font-extrabold underline smooth-press cursor-pointer hover:bg-[#EADCE0]"
                      : isCurrentMonth
                      ? "text-[#111111] font-semibold hover:bg-[#EADCE0]/50 smooth-press cursor-pointer"
                      : "text-[#A8A29E] font-medium opacity-70 hover:bg-[#EFECE6] smooth-press cursor-pointer"
                  }`}
                >
                  <span>{day.getDate()}</span>
                  {isBlocked && !isDisabled && (
                    <span
                      className={`absolute bottom-1 w-1.5 h-1.5 rounded-full ${
                        isSelected ? "bg-red-400" : "bg-red-500"
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </AnimatedModal>
    </>
  );
}
