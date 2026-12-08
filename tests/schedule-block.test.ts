import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_FALLBACK_BLOCK_REASON,
  blockToFormState,
  createDefaultBlockForm,
  findBlocksForDate,
  getBlockedDatesList,
  hasFullDayBlockConflict,
  parseScheduleBlockId,
  resolveBlockFormForDate,
  validateScheduleBlockInput,
  type ScheduleBlockRecord,
} from "@/lib/schedule-block";

describe("schedule-block helpers", () => {
  const sampleBlocks: ScheduleBlockRecord[] = [
    {
      id: 1,
      date: "2026-12-20",
      type: "dia",
      startTime: "",
      endTime: "",
      reason: "Folga de fim de ano",
    },
    {
      id: 2,
      date: "2026-12-22",
      type: "horario",
      startTime: "14:00",
      endTime: "16:00",
      reason: "Consulta médica",
    },
    {
      id: 3,
      date: "2026-12-22",
      type: "horario",
      startTime: "09:00",
      endTime: "11:00",
      reason: "Curso",
    },
  ];

  it("valida bloqueio de dia inteiro e normaliza campos", () => {
    const result = validateScheduleBlockInput({
      date: "2026-12-20",
      type: "dia",
      startTime: "10:00",
      endTime: "12:00",
      reason: "  Viagem  ",
    });

    assert.ok("data" in result);
    assert.deepEqual(result.data, {
      date: "2026-12-20",
      type: "dia",
      startTime: "",
      endTime: "",
      reason: "Viagem",
    });

    const fallback = validateScheduleBlockInput({
      date: "2026-12-20",
      type: "dia",
      reason: "   ",
    });
    assert.ok("data" in fallback);
    assert.equal(fallback.data.reason, DEFAULT_FALLBACK_BLOCK_REASON);
  });

  it("valida bloqueio de intervalo de horário e rejeita intervalos inválidos", () => {
    const valid = validateScheduleBlockInput({
      date: "2026-12-21",
      type: "horario",
      startTime: "12:00",
      endTime: "14:30",
      reason: "Almoço",
    });
    assert.ok("data" in valid);
    assert.equal(valid.data.type, "horario");
    assert.equal(valid.data.startTime, "12:00");
    assert.equal(valid.data.endTime, "14:30");

    const equalTimes = validateScheduleBlockInput({
      date: "2026-12-21",
      type: "horario",
      startTime: "14:00",
      endTime: "14:00",
    });
    assert.ok("error" in equalTimes);
    assert.equal(equalTimes.status, 400);

    const inverted = validateScheduleBlockInput({
      date: "2026-12-21",
      type: "horario",
      startTime: "15:00",
      endTime: "14:00",
    });
    assert.ok("error" in inverted);
    assert.equal(inverted.status, 400);

    const invalidDate = validateScheduleBlockInput({
      date: "2026-02-31",
      type: "dia",
    });
    assert.ok("error" in invalidDate);
    assert.equal(invalidDate.status, 400);
  });

  it("valida IDs de bloqueio corretamente", () => {
    assert.equal(parseScheduleBlockId(12), 12);
    assert.equal(parseScheduleBlockId("7"), 7);
    assert.equal(parseScheduleBlockId(0), null);
    assert.equal(parseScheduleBlockId(-3), null);
    assert.equal(parseScheduleBlockId(1.5), null);
    assert.equal(parseScheduleBlockId("abc"), null);
    assert.equal(parseScheduleBlockId(undefined), null);
  });

  it("seleciona o bloqueio existente para edição quando a data já está bloqueada", () => {
    const resolvedFullDay = resolveBlockFormForDate(sampleBlocks, "2026-12-20");
    assert.equal(resolvedFullDay.mode, "edit");
    assert.equal(resolvedFullDay.block?.id, 1);
    assert.equal(resolvedFullDay.form.date, "2026-12-20");
    assert.equal(resolvedFullDay.form.type, "dia");
    assert.equal(resolvedFullDay.form.reason, "Folga de fim de ano");
    // Preenche horários padrão para permitir trocar facilmente de dia inteiro para intervalo
    assert.equal(resolvedFullDay.form.startTime, "12:00");
    assert.equal(resolvedFullDay.form.endTime, "14:00");

    const resolvedIntervals = resolveBlockFormForDate(
      sampleBlocks,
      "2026-12-22"
    );
    assert.equal(resolvedIntervals.mode, "edit");
    assert.equal(resolvedIntervals.blocksOnDate.length, 2);
    // Ordenado pelo horário inicial: 09:00 antes de 14:00
    assert.equal(resolvedIntervals.block?.id, 3);
    assert.equal(resolvedIntervals.form.startTime, "09:00");
    assert.equal(resolvedIntervals.form.endTime, "11:00");
    assert.equal(resolvedIntervals.form.reason, "Curso");
  });

  it("retorna modo de criação quando a data selecionada não possui bloqueio", () => {
    const resolved = resolveBlockFormForDate(sampleBlocks, "2026-12-25");
    assert.equal(resolved.mode, "create");
    assert.equal(resolved.block, null);
    assert.deepEqual(resolved.blocksOnDate, []);
    assert.deepEqual(resolved.form, createDefaultBlockForm("2026-12-25"));
  });

  it("prioriza bloqueio de dia inteiro sobre intervalos na mesma data", () => {
    const mixed: ScheduleBlockRecord[] = [
      {
        id: 10,
        date: "2026-12-28",
        type: "horario",
        startTime: "08:00",
        endTime: "10:00",
        reason: "Manhã",
      },
      {
        id: 11,
        date: "2026-12-28",
        type: "dia",
        startTime: "",
        endTime: "",
        reason: "Dia todo",
      },
    ];

    const found = findBlocksForDate(mixed, "2026-12-28");
    assert.equal(found[0].id, 11);
    assert.equal(found[1].id, 10);
    assert.deepEqual(blockToFormState(found[0]), {
      date: "2026-12-28",
      type: "dia",
      startTime: "12:00",
      endTime: "14:00",
      reason: "Dia todo",
    });
  });

  it("detecta conflito de bloqueio de dia inteiro ignorando o próprio registro em edição", () => {
    assert.equal(hasFullDayBlockConflict(sampleBlocks, "2026-12-20"), true);
    assert.equal(hasFullDayBlockConflict(sampleBlocks, "2026-12-20", 1), false);
    assert.equal(hasFullDayBlockConflict(sampleBlocks, "2026-12-20", 2), true);
    assert.equal(hasFullDayBlockConflict(sampleBlocks, "2026-12-22"), false);
  });

  it("retorna lista única de datas bloqueadas para destaque no calendário", () => {
    assert.deepEqual(getBlockedDatesList(sampleBlocks), [
      "2026-12-20",
      "2026-12-22",
    ]);
  });

  it("expõe a ação update_block em /api/admin", () => {
    const adminRoutePath = path.join(
      process.cwd(),
      "src/app/api/admin/route.ts"
    );
    const source = fs.readFileSync(adminRoutePath, "utf8");
    assert.match(source, /action === "update_block"/);
    assert.match(source, /prisma\.scheduleBlock\.update/);
  });
});
