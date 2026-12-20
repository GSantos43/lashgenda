import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildMonthlyAgendaView,
  isRemainingPendingAppointment,
} from "@/lib/monthly-agenda";

describe("monthly-agenda — atendimentos restantes não concluídos do mês", () => {
  const sampleAppointments = [
    // Passado do mês atual (não deve contar)
    { date: "2026-12-10", status: "agendado" },
    { date: "2026-12-19", status: "concluido" },
    // Hoje (20/12): 1 agendado, 1 concluído, 1 cancelado -> só 1 deve contar
    { date: "2026-12-20", status: "agendado" },
    { date: "2026-12-20", status: "concluido" },
    { date: "2026-12-20", status: "cancelado" },
    // Dia futuro (22/12): 2 agendados -> 2 devem contar
    { date: "2026-12-22", status: "agendado" },
    { date: "2026-12-22", status: "agendado" },
    // Dia futuro (24/12): apenas concluído/cancelado -> 0 devem contar
    { date: "2026-12-24", status: "concluido" },
    { date: "2026-12-24", status: "cancelado" },
    // Próximo mês
    { date: "2027-01-05", status: "agendado" },
    { date: "2027-01-05", status: "concluido" },
  ];

  const sampleBlocks = [
    {
      date: "2026-12-25",
      type: "dia",
      startTime: "",
      endTime: "",
      reason: "Natal",
    },
    {
      date: "2026-12-26",
      type: "horario",
      startTime: "13:00",
      endTime: "16:00",
      reason: "Almoço",
    },
  ];

  it("identifica corretamente apenas atendimentos agendados restantes do mês", () => {
    assert.equal(
      isRemainingPendingAppointment(
        { date: "2026-12-20", status: "agendado" },
        "2026-12",
        "2026-12-20"
      ),
      true
    );
    assert.equal(
      isRemainingPendingAppointment(
        { date: "2026-12-20", status: "concluido" },
        "2026-12",
        "2026-12-20"
      ),
      false
    );
    assert.equal(
      isRemainingPendingAppointment(
        { date: "2026-12-20", status: "cancelado" },
        "2026-12",
        "2026-12-20"
      ),
      false
    );
    assert.equal(
      isRemainingPendingAppointment(
        { date: "2026-12-19", status: "agendado" },
        "2026-12",
        "2026-12-20"
      ),
      false
    );
  });

  it("exibe apenas dias de hoje em diante no mês atual e conta só atendimentos agendados", () => {
    const view = buildMonthlyAgendaView({
      currentYM: "2026-12",
      todayStr: "2026-12-20",
      selectedDate: "2026-12-20",
      onlyScheduledDays: false,
      appointments: sampleAppointments,
      blocks: sampleBlocks,
    });

    assert.equal(view.year, 2026);
    assert.equal(view.monthIndex, 11);
    assert.equal(view.totalRemainingPending, 3);
    assert.equal(view.remainingDays.length, 12); // 20..31 de dezembro
    assert.equal(view.remainingDays[0]?.fullDate, "2026-12-20");
    assert.equal(view.remainingDays[0]?.isToday, true);
    assert.equal(view.remainingDays[0]?.count, 1);

    const day22 = view.remainingDays.find((d) => d.fullDate === "2026-12-22");
    assert.equal(day22?.count, 2);

    const day24 = view.remainingDays.find((d) => d.fullDate === "2026-12-24");
    assert.equal(day24?.count, 0);

    const day25 = view.remainingDays.find((d) => d.fullDate === "2026-12-25");
    assert.equal(day25?.blockType, "dia");
    assert.equal(day25?.blockReason, "Natal");

    const day26 = view.remainingDays.find((d) => d.fullDate === "2026-12-26");
    assert.equal(day26?.blockType, "horario");
    assert.equal(day26?.blockReason, "13:00 às 16:00 • Almoço");
  });

  it("filtra apenas dias com pendentes quando onlyScheduledDays está ativo", () => {
    const view = buildMonthlyAgendaView({
      currentYM: "2026-12",
      todayStr: "2026-12-20",
      selectedDate: "2026-12-20",
      onlyScheduledDays: true,
      appointments: sampleAppointments,
      blocks: sampleBlocks,
    });

    assert.deepEqual(
      view.visibleDays.map((d) => ({ date: d.fullDate, count: d.count })),
      [
        { date: "2026-12-20", count: 1 },
        { date: "2026-12-22", count: 2 },
      ]
    );
  });

  it("exibe todos os dias de um mês futuro contando apenas agendados", () => {
    const view = buildMonthlyAgendaView({
      currentYM: "2027-01",
      todayStr: "2026-12-20",
      selectedDate: "2026-12-20",
      onlyScheduledDays: false,
      appointments: sampleAppointments,
      blocks: [],
    });

    assert.equal(view.remainingDays.length, 31);
    assert.equal(view.totalRemainingPending, 1);
    assert.equal(
      view.remainingDays.find((d) => d.fullDate === "2027-01-05")?.count,
      1
    );
  });

  it("retorna lista vazia e total 0 para mês já encerrado", () => {
    const view = buildMonthlyAgendaView({
      currentYM: "2026-11",
      todayStr: "2026-12-20",
      selectedDate: "2026-12-20",
      onlyScheduledDays: false,
      appointments: [{ date: "2026-11-15", status: "agendado" }],
      blocks: [],
    });

    assert.equal(view.totalRemainingPending, 0);
    assert.deepEqual(view.remainingDays, []);
    assert.deepEqual(view.visibleDays, []);
  });
});
