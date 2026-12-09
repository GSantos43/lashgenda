import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildAvailableDaysList,
  computeDayAvailability,
  formatAvailableSlotsShareText,
  getDatesForAvailabilityScope,
  getSlotPeriod,
  shiftDateStr,
} from "@/lib/available-slots";

describe("available-slots helpers", () => {
  it("classifica corretamente os turnos do dia (manhã, tarde e noite)", () => {
    assert.equal(getSlotPeriod("08:30"), "manha");
    assert.equal(getSlotPeriod("11:59"), "manha");
    assert.equal(getSlotPeriod("12:00"), "tarde");
    assert.equal(getSlotPeriod("17:59"), "tarde");
    assert.equal(getSlotPeriod("18:00"), "noite");
    assert.equal(getSlotPeriod("20:30"), "noite");
  });

  it("desloca datas corretamente incluindo virada de mês e ano", () => {
    assert.equal(shiftDateStr("2026-12-30", 3), "2027-01-02");
    assert.equal(shiftDateStr("2026-01-02", -3), "2025-12-30");
    assert.equal(shiftDateStr("2024-02-28", 1), "2024-02-29");
  });

  it("gera corretamente as datas para escopo de mês, 7 dias e dia específico", () => {
    const monthDates = getDatesForAvailabilityScope({
      scope: "mes",
      monthYear: "2026-12",
      weekStartDate: "2026-12-09",
      selectedDate: "2026-12-09",
      todayStr: "2026-12-28",
    });
    assert.deepEqual(monthDates, [
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
    ]);

    const weekDates = getDatesForAvailabilityScope({
      scope: "semana",
      monthYear: "2026-12",
      weekStartDate: "2026-12-09",
      selectedDate: "2026-12-09",
      todayStr: "2026-12-09",
    });
    assert.equal(weekDates.length, 7);
    assert.equal(weekDates[0], "2026-12-09");
    assert.equal(weekDates[6], "2026-12-15");

    const singleDayPast = getDatesForAvailabilityScope({
      scope: "dia",
      monthYear: "2026-12",
      weekStartDate: "2026-12-09",
      selectedDate: "2026-12-01",
      todayStr: "2026-12-09",
    });
    assert.deepEqual(singleDayPast, ["2026-12-01"]);
  });

  it("calcula disponibilidade respeitando agendamentos ativos, cancelados, bloqueios e antecedência", () => {
    const defaultSlots = ["09:00", "10:30", "13:30", "15:00", "18:00", "19:30"];

    // 2026-12-09 é quarta-feira (weekday = 3)
    const todayResult = computeDayAvailability({
      date: "2026-12-09",
      defaultSlots,
      weeklySlots: {},
      minAdvanceHours: 2,
      todayStr: "2026-12-09",
      currentTimeStr: "10:00",
      dayAppointments: [
        { date: "2026-12-09", time: "13:30", status: "agendado" },
        { date: "2026-12-09", time: "15:00", status: "cancelado" },
        { date: "2026-12-09", time: "18:00", status: "concluido" },
      ],
      dayBlocks: [
        {
          date: "2026-12-09",
          type: "horario",
          startTime: "19:00",
          endTime: "20:00",
          reason: "Evento",
        },
      ],
    });

    // 09:00 e 10:30 < 12:00 (10:00 + 2h), 13:30 agendado, 18:00 concluido, 19:30 bloqueado
    // 15:00 foi cancelado -> fica livre!
    assert.deepEqual(todayResult.availableSlots, ["15:00"]);
    assert.equal(todayResult.availableCount, 1);
    assert.equal(todayResult.occupiedCount, 2);

    // Filtrando por período "noite" quando só há vaga à tarde
    const nightFiltered = computeDayAvailability({
      date: "2026-12-09",
      defaultSlots,
      weeklySlots: {},
      minAdvanceHours: 2,
      todayStr: "2026-12-09",
      currentTimeStr: "10:00",
      dayAppointments: [
        { date: "2026-12-09", time: "13:30", status: "agendado" },
        { date: "2026-12-09", time: "18:00", status: "concluido" },
      ],
      dayBlocks: [
        {
          date: "2026-12-09",
          type: "horario",
          startTime: "19:00",
          endTime: "20:00",
        },
      ],
      periodOfDay: "noite",
    });
    assert.deepEqual(nightFiltered.availableSlots, []);
    assert.equal(nightFiltered.availableCount, 0);
    assert.equal(nightFiltered.unfilteredAvailableCount, 1);
  });

  it("identifica bloqueio de dia inteiro, dia da semana fechado e data passada", () => {
    const blockedDay = computeDayAvailability({
      date: "2026-12-10",
      defaultSlots: ["09:00", "14:00"],
      weeklySlots: {},
      minAdvanceHours: 1,
      todayStr: "2026-12-09",
      currentTimeStr: "08:00",
      dayAppointments: [],
      dayBlocks: [
        {
          date: "2026-12-10",
          type: "dia",
          startTime: "",
          endTime: "",
          reason: "Feriado",
        },
      ],
    });
    assert.equal(blockedDay.isFullDayBlocked, true);
    assert.equal(blockedDay.blockReason, "Feriado");
    assert.equal(blockedDay.availableCount, 0);

    // 2026-12-13 é domingo (weekday = 0)
    const closedSunday = computeDayAvailability({
      date: "2026-12-13",
      defaultSlots: ["09:00", "14:00"],
      weeklySlots: { "0": [] },
      minAdvanceHours: 1,
      todayStr: "2026-12-09",
      currentTimeStr: "08:00",
      dayAppointments: [],
      dayBlocks: [],
    });
    assert.equal(closedSunday.isClosedWeekday, true);
    assert.equal(closedSunday.availableCount, 0);

    const pastDay = computeDayAvailability({
      date: "2026-12-08",
      defaultSlots: ["09:00", "14:00"],
      weeklySlots: {},
      minAdvanceHours: 1,
      todayStr: "2026-12-09",
      currentTimeStr: "08:00",
      dayAppointments: [],
      dayBlocks: [],
    });
    assert.equal(pastDay.isPastDate, true);
    assert.equal(pastDay.availableCount, 0);
  });

  it("filtra por dias da semana e ordena por data e quantidade de vagas", () => {
    const dates = [
      "2026-12-09", // Qua (3) -> 2 livres
      "2026-12-10", // Qui (4) -> 3 livres
      "2026-12-11", // Sex (5) -> 1 livre
      "2026-12-12", // Sáb (6) -> 0 livres (bloqueado)
    ];

    const defaultSlots = ["09:00", "14:00", "18:00"];
    const appointments = [
      { date: "2026-12-09", time: "9:00", status: "agendado" }, // testa normalização "9:00"
      { date: "2026-12-11", time: "09:00", status: "agendado" },
      { date: "2026-12-11", time: "14:00", status: "agendado" },
    ];
    const blocks = [
      {
        date: "2026-12-12",
        type: "dia",
        startTime: "",
        endTime: "",
        reason: "Folga",
      },
    ];

    const asc = buildAvailableDaysList({
      dates,
      defaultSlots,
      weeklySlots: {},
      minAdvanceHours: 0,
      appointments,
      blocks,
      todayStr: "2026-12-09",
      currentTimeStr: "07:00",
      onlyAvailableDays: true,
      sortBy: "date_asc",
    });
    assert.deepEqual(
      asc.map((d) => d.date),
      ["2026-12-09", "2026-12-10", "2026-12-11"]
    );

    const desc = buildAvailableDaysList({
      dates,
      defaultSlots,
      weeklySlots: {},
      minAdvanceHours: 0,
      appointments,
      blocks,
      todayStr: "2026-12-09",
      currentTimeStr: "07:00",
      onlyAvailableDays: true,
      sortBy: "date_desc",
    });
    assert.deepEqual(
      desc.map((d) => d.date),
      ["2026-12-11", "2026-12-10", "2026-12-09"]
    );

    const mostSlots = buildAvailableDaysList({
      dates,
      defaultSlots,
      weeklySlots: {},
      minAdvanceHours: 0,
      appointments,
      blocks,
      todayStr: "2026-12-09",
      currentTimeStr: "07:00",
      onlyAvailableDays: true,
      sortBy: "slots_desc",
    });
    assert.deepEqual(
      mostSlots.map((d) => d.date),
      ["2026-12-10", "2026-12-09", "2026-12-11"]
    );

    const fewestSlotsIncludingBlocked = buildAvailableDaysList({
      dates,
      defaultSlots,
      weeklySlots: {},
      minAdvanceHours: 0,
      appointments,
      blocks,
      todayStr: "2026-12-09",
      currentTimeStr: "07:00",
      onlyAvailableDays: false,
      sortBy: "slots_asc",
    });
    assert.deepEqual(
      fewestSlotsIncludingBlocked.map((d) => d.date),
      ["2026-12-12", "2026-12-11", "2026-12-09", "2026-12-10"]
    );

    const onlyThuAndFri = buildAvailableDaysList({
      dates,
      defaultSlots,
      weeklySlots: {},
      minAdvanceHours: 0,
      appointments,
      blocks,
      todayStr: "2026-12-09",
      currentTimeStr: "07:00",
      selectedWeekdays: [4, 5],
      onlyAvailableDays: true,
    });
    assert.deepEqual(
      onlyThuAndFri.map((d) => d.date),
      ["2026-12-10", "2026-12-11"]
    );
  });

  it("formata o texto compartilhável de horários disponíveis ignorando dias sem vagas", () => {
    const days = buildAvailableDaysList({
      dates: ["2026-12-09", "2026-12-10", "2026-12-11"],
      defaultSlots: ["09:00", "15:00"],
      weeklySlots: {},
      minAdvanceHours: 0,
      appointments: [
        { date: "2026-12-10", time: "09:00", status: "agendado" },
        { date: "2026-12-10", time: "15:00", status: "agendado" },
      ],
      blocks: [],
      todayStr: "2026-12-09",
      currentTimeStr: "07:00",
      onlyAvailableDays: false,
    });

    const text = formatAvailableSlotsShareText(days);
    assert.equal(
      text,
      "Horários disponíveis:\n\n• Qua, 09/12 (Hoje): 09:00, 15:00\n• Sex, 11/12: 09:00, 15:00"
    );
  });
});
