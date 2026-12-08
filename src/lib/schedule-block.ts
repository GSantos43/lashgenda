import {
  normalizeAppointmentDate,
  normalizeAppointmentTime,
} from "./appointment-slot";
import { timeToMinutes } from "./appointment-edit";

export type ScheduleBlockType = "dia" | "horario";

export interface ScheduleBlockRecord {
  id: number;
  date: string;
  type: string;
  startTime: string;
  endTime: string;
  reason: string;
}

export interface ScheduleBlockFormState {
  date: string;
  type: ScheduleBlockType;
  startTime: string;
  endTime: string;
  reason: string;
}

export const DEFAULT_BLOCK_REASON = "Folga / Horário de Almoço";
export const DEFAULT_FALLBACK_BLOCK_REASON = "Agenda fechada / Folga";
export const DEFAULT_BLOCK_START_TIME = "12:00";
export const DEFAULT_BLOCK_END_TIME = "14:00";

export function createDefaultBlockForm(date = ""): ScheduleBlockFormState {
  return {
    date,
    type: "dia",
    startTime: DEFAULT_BLOCK_START_TIME,
    endTime: DEFAULT_BLOCK_END_TIME,
    reason: DEFAULT_BLOCK_REASON,
  };
}

export function blockToFormState(
  block: ScheduleBlockRecord
): ScheduleBlockFormState {
  const type: ScheduleBlockType =
    block.type === "horario" ? "horario" : "dia";
  return {
    date: block.date,
    type,
    startTime: block.startTime || DEFAULT_BLOCK_START_TIME,
    endTime: block.endTime || DEFAULT_BLOCK_END_TIME,
    reason: block.reason || "",
  };
}

export function parseScheduleBlockId(rawId: unknown): number | null {
  const parsed = Number(rawId);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    return null;
  }
  return parsed;
}

export interface ValidatedScheduleBlockInput {
  date: string;
  type: ScheduleBlockType;
  startTime: string;
  endTime: string;
  reason: string;
}

export type ScheduleBlockValidationResult =
  | { data: ValidatedScheduleBlockInput }
  | { error: string; status: number };

export function validateScheduleBlockInput(input: {
  date?: unknown;
  type?: unknown;
  startTime?: unknown;
  endTime?: unknown;
  reason?: unknown;
}): ScheduleBlockValidationResult {
  const normalizedDate = normalizeAppointmentDate(input.date);
  if (!normalizedDate) {
    return {
      error: "Selecione uma data válida para o bloqueio.",
      status: 400,
    };
  }

  const blockType: ScheduleBlockType =
    input.type === "horario" ? "horario" : "dia";
  let normalizedStart = "";
  let normalizedEnd = "";

  if (blockType === "horario") {
    const parsedStart = normalizeAppointmentTime(
      input.startTime || DEFAULT_BLOCK_START_TIME
    );
    const parsedEnd = normalizeAppointmentTime(
      input.endTime || DEFAULT_BLOCK_END_TIME
    );
    if (
      !parsedStart ||
      !parsedEnd ||
      timeToMinutes(parsedStart) >= timeToMinutes(parsedEnd)
    ) {
      return {
        error:
          "Informe um intervalo de horário válido (o horário de início deve ser anterior ao término).",
        status: 400,
      };
    }
    normalizedStart = parsedStart;
    normalizedEnd = parsedEnd;
  }

  const normalizedReason =
    (typeof input.reason === "string" ? input.reason.trim() : "") ||
    DEFAULT_FALLBACK_BLOCK_REASON;

  return {
    data: {
      date: normalizedDate,
      type: blockType,
      startTime: normalizedStart,
      endTime: normalizedEnd,
      reason: normalizedReason,
    },
  };
}

export function findBlocksForDate<T extends ScheduleBlockRecord>(
  blocks: readonly T[],
  date: string
): T[] {
  if (!date) return [];
  return blocks
    .filter((b) => b.date === date)
    .slice()
    .sort((a, b) => {
      if (a.type === "dia" && b.type !== "dia") return -1;
      if (b.type === "dia" && a.type !== "dia") return 1;
      const startCmp = (a.startTime || "").localeCompare(b.startTime || "");
      if (startCmp !== 0) return startCmp;
      return a.id - b.id;
    });
}

export function resolveBlockFormForDate<T extends ScheduleBlockRecord>(
  blocks: readonly T[],
  date: string
): {
  mode: "edit" | "create";
  block: T | null;
  blocksOnDate: T[];
  form: ScheduleBlockFormState;
} {
  const blocksOnDate = findBlocksForDate(blocks, date);
  if (blocksOnDate.length > 0) {
    const primary = blocksOnDate[0];
    return {
      mode: "edit",
      block: primary,
      blocksOnDate,
      form: blockToFormState(primary),
    };
  }
  return {
    mode: "create",
    block: null,
    blocksOnDate: [],
    form: createDefaultBlockForm(date),
  };
}

export function hasFullDayBlockConflict(
  blocks: readonly Pick<ScheduleBlockRecord, "id" | "date" | "type">[],
  date: string,
  excludeId?: number
): boolean {
  return blocks.some(
    (b) =>
      b.date === date &&
      b.type === "dia" &&
      (excludeId === undefined || b.id !== excludeId)
  );
}

export function getBlockedDatesList(
  blocks: readonly Pick<ScheduleBlockRecord, "date">[]
): string[] {
  return Array.from(new Set(blocks.map((b) => b.date).filter(Boolean)));
}
