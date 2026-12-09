"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowUpDown,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  RotateCcw,
  SlidersHorizontal,
} from "lucide-react";
import { DatePicker } from "@/components/DatePicker";
import { getBrazilNowParts } from "@/lib/appointment-edit";
import {
  buildAvailableDaysList,
  formatAvailableSlotsShareText,
  getDatesForAvailabilityScope,
  shiftDateStr,
  type AvailabilityAppointmentLike,
  type AvailabilityBlockLike,
  type AvailabilityPeriodOfDay,
  type AvailabilityScope,
  type AvailabilitySortOption,
  type DayAvailability,
} from "@/lib/available-slots";
import { getMonthBounds, shiftMonthYear } from "@/lib/finance-summary";
import type { WeeklySlots } from "@/lib/schedule";

const MONTHS_PT = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

const MONTHS_SHORT_PT = [
  "Jan",
  "Fev",
  "Mar",
  "Abr",
  "Mai",
  "Jun",
  "Jul",
  "Ago",
  "Set",
  "Out",
  "Nov",
  "Dez",
];

const WEEKDAYS_FULL_PT = [
  "Domingo",
  "Segunda",
  "Terça",
  "Quarta",
  "Quinta",
  "Sexta",
  "Sábado",
];

const WEEKDAYS_PILL_PT = [
  { day: 1, label: "Seg" },
  { day: 2, label: "Ter" },
  { day: 3, label: "Qua" },
  { day: 4, label: "Qui" },
  { day: 5, label: "Sex" },
  { day: 6, label: "Sáb" },
  { day: 0, label: "Dom" },
];

const PERIOD_OPTIONS: Array<{
  id: AvailabilityPeriodOfDay;
  label: string;
}> = [
  { id: "todos", label: "Todos" },
  { id: "manha", label: "Manhã" },
  { id: "tarde", label: "Tarde" },
  { id: "noite", label: "Noite" },
];

const PERIOD_LABEL_IN_TEXT: Record<AvailabilityPeriodOfDay, string> = {
  todos: "",
  manha: "de manhã",
  tarde: "à tarde",
  noite: "à noite",
};

interface AdminAvailableSlotsTabProps {
  todayStr: string;
  initialMonthYear: string;
  initialDate: string;
  defaultSlots: string[];
  weeklySlots: WeeklySlots;
  minAdvanceHours: number;
  appointments: AvailabilityAppointmentLike[];
  blocks: AvailabilityBlockLike[];
  onSelectSlotToBook: (date: string, time: string) => void;
  onOpenDayInHome: (date: string) => void;
  onOpenScheduleSettings: () => void;
  onShowToast: (message: string) => void;
}

function formatDayMonthShort(dateStr: string): string {
  const [, m, d] = dateStr.split("-");
  const monthIdx = (Number(m) || 1) - 1;
  return `${d} ${MONTHS_SHORT_PT[monthIdx] || ""}`;
}

function getUnavailableDescription(
  day: DayAvailability,
  periodOfDay: AvailabilityPeriodOfDay
): string {
  if (day.isFullDayBlocked) {
    return day.blockReason || "Agenda fechada neste dia.";
  }
  if (day.isClosedWeekday) {
    return "Não há atendimento configurado neste dia da semana.";
  }
  if (day.isPastDate) {
    return "Esta data já passou.";
  }
  if (day.unfilteredAvailableCount > 0 && periodOfDay !== "todos") {
    return `Sem horários livres ${PERIOD_LABEL_IN_TEXT[periodOfDay]} (${day.unfilteredAvailableCount} ${
      day.unfilteredAvailableCount === 1 ? "horário livre" : "horários livres"
    } em outros turnos).`;
  }
  return "Todos os horários deste dia estão ocupados ou encerrados.";
}

export function AdminAvailableSlotsTab({
  todayStr,
  initialMonthYear,
  initialDate,
  defaultSlots,
  weeklySlots,
  minAdvanceHours,
  appointments,
  blocks,
  onSelectSlotToBook,
  onOpenDayInHome,
  onOpenScheduleSettings,
  onShowToast,
}: AdminAvailableSlotsTabProps) {
  const fallbackNow = getBrazilNowParts();
  const effectiveToday = todayStr || fallbackNow.date;
  const currentTimeStr = fallbackNow.time;

  const [scope, setScope] = useState<AvailabilityScope>("mes");
  const [monthYear, setMonthYear] = useState<string>(
    initialMonthYear || effectiveToday.slice(0, 7)
  );
  const [weekStartDate, setWeekStartDate] = useState<string>(effectiveToday);
  const [selectedDate, setSelectedDate] = useState<string>(
    initialDate || effectiveToday
  );
  const [selectedWeekdays, setSelectedWeekdays] = useState<number[]>([]);
  const [periodOfDay, setPeriodOfDay] =
    useState<AvailabilityPeriodOfDay>("todos");
  const [sortBy, setSortBy] = useState<AvailabilitySortOption>("date_asc");
  const [onlyAvailableDays, setOnlyAvailableDays] = useState<boolean>(true);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const monthBounds = useMemo(
    () => getMonthBounds(monthYear || effectiveToday.slice(0, 7)),
    [monthYear, effectiveToday]
  );

  const datesInScope = useMemo(
    () =>
      getDatesForAvailabilityScope({
        scope,
        monthYear: monthBounds.monthYear,
        weekStartDate,
        selectedDate,
        todayStr: effectiveToday,
        hidePastDays: scope !== "dia",
      }),
    [scope, monthBounds.monthYear, weekStartDate, selectedDate, effectiveToday]
  );

  const visibleDays = useMemo(
    () =>
      buildAvailableDaysList({
        dates: datesInScope,
        defaultSlots,
        weeklySlots,
        minAdvanceHours,
        appointments,
        blocks,
        todayStr: effectiveToday,
        currentTimeStr,
        periodOfDay,
        selectedWeekdays: scope === "dia" ? [] : selectedWeekdays,
        onlyAvailableDays: scope === "dia" ? false : onlyAvailableDays,
        sortBy: scope === "dia" ? "date_asc" : sortBy,
      }),
    [
      datesInScope,
      defaultSlots,
      weeklySlots,
      minAdvanceHours,
      appointments,
      blocks,
      effectiveToday,
      currentTimeStr,
      periodOfDay,
      selectedWeekdays,
      onlyAvailableDays,
      sortBy,
      scope,
    ]
  );

  const summary = useMemo(() => {
    let totalSlots = 0;
    let daysWithSlots = 0;
    for (const day of visibleDays) {
      if (day.availableCount > 0) {
        totalSlots += day.availableCount;
        daysWithSlots += 1;
      }
    }
    return { totalSlots, daysWithSlots };
  }, [visibleDays]);

  const hasCustomFilters =
    periodOfDay !== "todos" ||
    (scope !== "dia" &&
      (selectedWeekdays.length > 0 ||
        sortBy !== "date_asc" ||
        !onlyAvailableDays));

  const toggleWeekday = (weekday: number) => {
    setSelectedWeekdays((prev) =>
      prev.includes(weekday)
        ? prev.filter((item) => item !== weekday)
        : [...prev, weekday]
    );
  };

  const resetFilters = () => {
    setSelectedWeekdays([]);
    setPeriodOfDay("todos");
    setSortBy("date_asc");
    setOnlyAvailableDays(true);
  };

  const handleCopyDays = async (daysToCopy: DayAvailability[], key: string) => {
    const text = formatAvailableSlotsShareText(daysToCopy);
    if (!text) return;

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = text;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
      }
      setCopiedKey(key);
      onShowToast("Horários disponíveis copiados!");
      setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 2000);
    } catch {
      onShowToast("Não foi possível copiar os horários.");
    }
  };

  const weekEndDate = shiftDateStr(weekStartDate, 6);

  return (
    <div
      key="sub-agenda-horarios"
      className="space-y-4 animate-card"
      style={{ animationDelay: "70ms" }}
    >
      {/* Controls & Filters Card */}
      <section className="p-4 rounded-[24px] bg-white shadow-[0_2px_12px_rgba(0,0,0,0.02)] space-y-3.5">
        {/* Scope Selector: Mês | 7 dias | Por dia */}
        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#F4F1EC]">
          {(
            [
              { id: "mes", label: "Mês" },
              { id: "semana", label: "7 dias" },
              { id: "dia", label: "Por dia" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setScope(item.id)}
              className={`py-2 px-2 rounded-lg text-[11px] font-bold smooth-press cursor-pointer transition ${
                scope === item.id
                  ? "bg-[#141519] text-white shadow-2xs"
                  : "text-[#78716C] hover:text-[#111111]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Period Navigator */}
        {scope === "mes" && (
          <div className="p-2.5 rounded-2xl bg-[#FAF8F5] border border-[#EFECE6] flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() =>
                setMonthYear(shiftMonthYear(monthBounds.monthYear, -1))
              }
              aria-label="Mês anterior"
              className="w-9 h-9 rounded-xl bg-white border border-[#E5E0D8] hover:bg-[#F3EFEA] flex items-center justify-center text-[#111111] smooth-press cursor-pointer shrink-0"
            >
              <ChevronLeft className="w-4 h-4 stroke-[2.2]" />
            </button>

            <div className="text-center min-w-0">
              <span className="block text-[14px] font-extrabold text-[#111111] tracking-tight truncate">
                {MONTHS_PT[monthBounds.monthIndex]} {monthBounds.year}
              </span>
              <span className="block text-[11px] font-semibold text-[#78716C]">
                {summary.totalSlots}{" "}
                {summary.totalSlots === 1
                  ? "horário disponível"
                  : "horários disponíveis"}
              </span>
            </div>

            <button
              type="button"
              onClick={() =>
                setMonthYear(shiftMonthYear(monthBounds.monthYear, 1))
              }
              aria-label="Próximo mês"
              className="w-9 h-9 rounded-xl bg-white border border-[#E5E0D8] hover:bg-[#F3EFEA] flex items-center justify-center text-[#111111] smooth-press cursor-pointer shrink-0"
            >
              <ChevronRight className="w-4 h-4 stroke-[2.2]" />
            </button>
          </div>
        )}

        {scope === "semana" && (
          <div className="p-2.5 rounded-2xl bg-[#FAF8F5] border border-[#EFECE6] flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() =>
                setWeekStartDate((prev) => shiftDateStr(prev, -7))
              }
              aria-label="7 dias anteriores"
              className="w-9 h-9 rounded-xl bg-white border border-[#E5E0D8] hover:bg-[#F3EFEA] flex items-center justify-center text-[#111111] smooth-press cursor-pointer shrink-0"
            >
              <ChevronLeft className="w-4 h-4 stroke-[2.2]" />
            </button>

            <div className="text-center min-w-0">
              <span className="block text-[13px] font-extrabold text-[#111111] tracking-tight truncate">
                {formatDayMonthShort(weekStartDate)} a{" "}
                {formatDayMonthShort(weekEndDate)}
              </span>
              <span className="block text-[11px] font-semibold text-[#78716C]">
                {summary.totalSlots}{" "}
                {summary.totalSlots === 1
                  ? "horário disponível"
                  : "horários disponíveis"}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setWeekStartDate((prev) => shiftDateStr(prev, 7))}
              aria-label="Próximos 7 dias"
              className="w-9 h-9 rounded-xl bg-white border border-[#E5E0D8] hover:bg-[#F3EFEA] flex items-center justify-center text-[#111111] smooth-press cursor-pointer shrink-0"
            >
              <ChevronRight className="w-4 h-4 stroke-[2.2]" />
            </button>
          </div>
        )}

        {scope === "dia" && (
          <div className="p-2.5 rounded-2xl bg-[#FAF8F5] border border-[#EFECE6] flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setSelectedDate((prev) => shiftDateStr(prev, -1))}
              aria-label="Dia anterior"
              className="w-9 h-9 rounded-xl bg-white border border-[#E5E0D8] hover:bg-[#F3EFEA] flex items-center justify-center text-[#111111] smooth-press cursor-pointer shrink-0"
            >
              <ChevronLeft className="w-4 h-4 stroke-[2.2]" />
            </button>

            <div className="flex-1 flex justify-center">
              <DatePicker
                variant="compact"
                title="Filtrar por dia"
                value={selectedDate}
                onChange={setSelectedDate}
                label={
                  selectedDate === effectiveToday
                    ? `${selectedDate.split("-").reverse().join("/")} (Hoje)`
                    : selectedDate.split("-").reverse().join("/")
                }
              />
            </div>

            <button
              type="button"
              onClick={() => setSelectedDate((prev) => shiftDateStr(prev, 1))}
              aria-label="Próximo dia"
              className="w-9 h-9 rounded-xl bg-white border border-[#E5E0D8] hover:bg-[#F3EFEA] flex items-center justify-center text-[#111111] smooth-press cursor-pointer shrink-0"
            >
              <ChevronRight className="w-4 h-4 stroke-[2.2]" />
            </button>
          </div>
        )}

        {/* Turno Filter */}
        <div className="space-y-1.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#78716C] block">
            Período do dia
          </span>
          <div className="grid grid-cols-4 gap-1.5">
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriodOfDay(opt.id)}
                className={`py-2 px-2 rounded-xl text-[11px] font-bold border smooth-press cursor-pointer transition ${
                  periodOfDay === opt.id
                    ? "bg-[#141519] text-white border-[#141519] shadow-2xs"
                    : "bg-[#FAF8F5] text-[#57534E] border-[#E5E0D8] hover:bg-[#F4F1EC]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Multi-day Filters: Weekday pills + Sort + Only Available Toggle */}
        {scope !== "dia" && (
          <>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#78716C]">
                  Filtrar por dia da semana
                </span>
                {selectedWeekdays.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedWeekdays([])}
                    className="text-[10px] font-extrabold text-[#111111] hover:underline cursor-pointer"
                  >
                    Todos os dias
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                <button
                  type="button"
                  onClick={() => setSelectedWeekdays([])}
                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border shrink-0 smooth-press cursor-pointer transition ${
                    selectedWeekdays.length === 0
                      ? "bg-[#141519] text-white border-[#141519]"
                      : "bg-[#FAF8F5] text-[#57534E] border-[#E5E0D8] hover:bg-[#F4F1EC]"
                  }`}
                >
                  Todos
                </button>
                {WEEKDAYS_PILL_PT.map((wd) => {
                  const active = selectedWeekdays.includes(wd.day);
                  return (
                    <button
                      key={wd.day}
                      type="button"
                      onClick={() => toggleWeekday(wd.day)}
                      className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border shrink-0 smooth-press cursor-pointer transition ${
                        active
                          ? "bg-[#141519] text-white border-[#141519]"
                          : "bg-[#FAF8F5] text-[#57534E] border-[#E5E0D8] hover:bg-[#F4F1EC]"
                      }`}
                    >
                      {wd.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-2.5 border-t border-[#F0ECE6] flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <ArrowUpDown className="w-3.5 h-3.5 text-[#78716C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <select
                  aria-label="Ordenar dias"
                  value={sortBy}
                  onChange={(e) =>
                    setSortBy(e.target.value as AvailabilitySortOption)
                  }
                  className="w-full pl-8 pr-3 py-2 rounded-xl bg-[#FAF8F5] border border-[#E5E0D8] text-[11px] font-bold text-[#111111] cursor-pointer"
                >
                  <option value="date_asc">Ordenar: Dias mais próximos</option>
                  <option value="date_desc">Ordenar: Dias mais distantes</option>
                  <option value="slots_desc">Ordenar: Mais horários livres</option>
                  <option value="slots_asc">Ordenar: Menos horários livres</option>
                </select>
              </div>

              <button
                type="button"
                onClick={() => setOnlyAvailableDays((prev) => !prev)}
                className={`px-3 py-2 rounded-xl text-[11px] font-bold border shrink-0 smooth-press cursor-pointer transition ${
                  onlyAvailableDays
                    ? "bg-[#141519] text-white border-[#141519]"
                    : "bg-[#FAF8F5] text-[#57534E] border-[#E5E0D8] hover:bg-[#F4F1EC]"
                }`}
              >
                Só com vagas
              </button>
            </div>
          </>
        )}
      </section>

      {/* Results Summary & Quick Copy Bar */}
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="min-w-0">
          <p className="text-[11px] font-bold text-[#78716C] truncate">
            {summary.totalSlots > 0 ? (
              <>
                <span className="text-[#111111] font-extrabold">
                  {summary.totalSlots}
                </span>{" "}
                {summary.totalSlots === 1 ? "horário livre" : "horários livres"}{" "}
                em{" "}
                <span className="text-[#111111] font-extrabold">
                  {summary.daysWithSlots}
                </span>{" "}
                {summary.daysWithSlots === 1 ? "dia" : "dias"}
              </>
            ) : (
              "Nenhuma vaga disponível no filtro atual"
            )}
          </p>
          {summary.totalSlots > 0 && (
            <p className="text-[10px] font-medium text-[#A8A29E]">
              Toque em um horário para agendar manualmente
            </p>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {hasCustomFilters && (
            <button
              type="button"
              onClick={resetFilters}
              aria-label="Limpar filtros"
              title="Limpar filtros"
              className="px-2.5 py-1.5 rounded-xl bg-white border border-[#E5E0D8] hover:bg-[#F4F1EC] text-[11px] font-bold text-[#57534E] flex items-center gap-1 smooth-press cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Limpar</span>
            </button>
          )}

          {summary.totalSlots > 0 && (
            <button
              type="button"
              onClick={() => handleCopyDays(visibleDays, "all")}
              className="px-3 py-1.5 rounded-xl bg-[#141519] hover:bg-zinc-800 text-white text-[11px] font-bold flex items-center gap-1.5 shadow-2xs smooth-press cursor-pointer"
            >
              {copiedKey === "all" ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#10B981]" />
                  <span>Copiado</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copiar</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Days & Available Slots List */}
      {visibleDays.length === 0 ? (
        <div className="p-8 rounded-[22px] bg-white border border-[#EFECE6] text-center space-y-3 shadow-2xs animate-expand">
          <div className="w-11 h-11 rounded-2xl bg-[#F4F1EC] text-[#78716C] flex items-center justify-center mx-auto">
            <Clock className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-extrabold text-[#111111]">
              Nenhum horário disponível encontrado
            </p>
            <p className="text-xs text-[#78716C] leading-relaxed">
              {hasCustomFilters
                ? "Tente ajustar o turno, os dias da semana ou desativar o filtro de vagas."
                : "Todos os horários deste período estão preenchidos, bloqueados ou fechados."}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {hasCustomFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="px-3.5 py-2 rounded-xl bg-[#141519] text-white text-xs font-bold smooth-press cursor-pointer"
              >
                Limpar filtros
              </button>
            )}
            {scope === "mes" && (
              <button
                type="button"
                onClick={() =>
                  setMonthYear(shiftMonthYear(monthBounds.monthYear, 1))
                }
                className="px-3.5 py-2 rounded-xl bg-[#F4F1EC] hover:bg-[#EAE5DD] text-[#111111] text-xs font-bold smooth-press cursor-pointer"
              >
                Ver próximo mês
              </button>
            )}
            <button
              type="button"
              onClick={onOpenScheduleSettings}
              className="px-3.5 py-2 rounded-xl bg-white border border-[#E5E0D8] hover:bg-[#F4F1EC] text-[#111111] text-xs font-bold flex items-center gap-1.5 smooth-press cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Ajustar horários</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          {visibleDays.map((day) => {
            const [, monthStr, dayStr] = day.date.split("-");
            const monthIdx = (Number(monthStr) || 1) - 1;
            const hasSlots = day.availableCount > 0;
            const isDayCopied = copiedKey === day.date;

            return (
              <article
                key={day.date}
                className={`p-4 rounded-[22px] border space-y-3 transition-colors ${
                  day.isToday
                    ? "bg-white border-[#141519] shadow-[0_4px_14px_rgba(0,0,0,0.04)]"
                    : hasSlots
                    ? "bg-white border-transparent shadow-[0_2px_10px_rgba(0,0,0,0.025)]"
                    : "bg-white/80 border-[#EFECE6]"
                }`}
              >
                {/* Day Header */}
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-11 h-11 rounded-2xl flex flex-col items-center justify-center shrink-0 ${
                        day.isToday
                          ? "bg-[#141519] text-white"
                          : hasSlots
                          ? "bg-[#EADCE0] text-[#111111]"
                          : "bg-[#F4F1EC] text-[#78716C]"
                      }`}
                    >
                      <span className="text-[15px] font-extrabold leading-none">
                        {dayStr}
                      </span>
                      <span
                        className={`text-[9px] font-bold uppercase mt-0.5 ${
                          day.isToday ? "text-zinc-300" : "text-[#78716C]"
                        }`}
                      >
                        {MONTHS_SHORT_PT[monthIdx]}
                      </span>
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[14px] font-extrabold text-[#111111] truncate">
                          {WEEKDAYS_FULL_PT[day.weekday]}
                        </span>
                        {day.isToday && (
                          <span className="px-2 py-0.5 rounded-full bg-[#10B981]/15 text-[#059669] text-[10px] font-extrabold uppercase">
                            Hoje
                          </span>
                        )}
                        {day.isFullDayBlocked && (
                          <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-700 text-[10px] font-bold">
                            Bloqueado
                          </span>
                        )}
                        {day.isClosedWeekday && (
                          <span className="px-2 py-0.5 rounded-full bg-[#F4F1EC] text-[#78716C] text-[10px] font-bold">
                            Fechado
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] font-semibold text-[#78716C] mt-0.5 truncate">
                        {hasSlots
                          ? `${day.availableCount} ${
                              day.availableCount === 1
                                ? "horário disponível"
                                : "horários disponíveis"
                            }${
                              day.occupiedCount > 0
                                ? ` • ${day.occupiedCount} ocupado${
                                    day.occupiedCount === 1 ? "" : "s"
                                  }`
                                : ""
                            }`
                          : day.isPastDate
                          ? "Data encerrada"
                          : day.isFullDayBlocked || day.isClosedWeekday
                          ? "Sem atendimento"
                          : "Sem vagas disponíveis"}
                      </p>
                    </div>
                  </div>

                  {/* Day Actions */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    {hasSlots && (
                      <button
                        type="button"
                        onClick={() => handleCopyDays([day], day.date)}
                        aria-label={`Copiar horários de ${day.date}`}
                        title="Copiar horários deste dia"
                        className="w-8 h-8 rounded-xl bg-[#FAF8F5] hover:bg-[#F4F1EC] border border-[#E5E0D8] flex items-center justify-center text-[#111111] smooth-press cursor-pointer"
                      >
                        {isDayCopied ? (
                          <Check className="w-3.5 h-3.5 text-[#10B981]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onOpenDayInHome(day.date)}
                      aria-label={`Ver agendamentos de ${day.date}`}
                      title="Abrir este dia na agenda"
                      className="w-8 h-8 rounded-xl bg-[#FAF8F5] hover:bg-[#F4F1EC] border border-[#E5E0D8] flex items-center justify-center text-[#78716C] hover:text-[#111111] smooth-press cursor-pointer"
                    >
                      <Calendar className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Available Slots Chips or Empty Reason */}
                {hasSlots ? (
                  <div className="flex flex-wrap gap-2 pt-2.5 border-t border-[#F4F1EC]">
                    {day.availableSlots.map((time) => (
                      <button
                        key={time}
                        type="button"
                        onClick={() => onSelectSlotToBook(day.date, time)}
                        title={`Agendar em ${dayStr}/${monthStr} às ${time}`}
                        className="px-3 py-2 rounded-xl bg-[#FAF8F5] hover:bg-[#141519] text-[#111111] hover:text-white border border-[#E5E0D8] hover:border-[#141519] text-xs font-extrabold flex items-center gap-1.5 smooth-press cursor-pointer transition-colors"
                      >
                        <Clock className="w-3.5 h-3.5 opacity-60" />
                        <span>{time}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="px-3 py-2.5 rounded-xl bg-[#FAF8F5] border border-[#EFECE6] text-[11px] font-medium text-[#78716C]">
                    {getUnavailableDescription(day, periodOfDay)}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
