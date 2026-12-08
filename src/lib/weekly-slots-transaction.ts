import {
  type WeeklySlots,
  normalizeSlots,
  parseSlots,
  parseWeeklySlots,
  slotsForWeekday,
} from "./schedule";

const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const MAX_BATCH_OPERATIONS = 50;

export type WeeklySlotOperation =
  | { type: "remove_slot"; weekday: number; slot: string }
  | { type: "add_slot"; weekday: number; slot: string }
  | { type: "close_day"; weekday: number }
  | { type: "open_day"; weekday: number }
  | { type: "set_day_slots"; weekday: number; slots: string[] };

export interface WeeklySlotsMutationResult {
  weeklySlots: WeeklySlots;
  availableSlots: string[];
}

export interface WeeklySlotsMutationTx {
  acquireLock?: () => Promise<void>;
  findStudioConfigForUpdate: () => Promise<{
    availableSlotsJson: string;
    weeklySlotsJson: string;
  } | null>;
  updateWeeklySlotsJson: (weeklySlotsJson: string) => Promise<void>;
}

function parseWeekday(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value)) return null;
  if (value < 0 || value > 6) return null;
  return value;
}

function parseSingleSlot(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!TIME_PATTERN.test(trimmed)) return null;
  return trimmed;
}

function cloneWeeklySlots(weeklySlots: WeeklySlots): WeeklySlots {
  const clone: WeeklySlots = {};
  for (const [key, slots] of Object.entries(weeklySlots)) {
    clone[key] = [...slots];
  }
  return clone;
}

function areStringArraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function parseWeeklySlotOperation(
  raw: unknown
): { operation: WeeklySlotOperation } | { error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { error: "Operação de horário inválida." };
  }

  const candidate = raw as Record<string, unknown>;
  const weekday = parseWeekday(candidate.weekday);
  if (weekday === null) {
    return { error: "Dia da semana inválido." };
  }

  const type = candidate.type;

  if (type === "remove_slot" || type === "add_slot") {
    const slot = parseSingleSlot(candidate.slot);
    if (!slot) {
      return { error: "Horário inválido. Use o formato HH:mm." };
    }
    return { operation: { type, weekday, slot } };
  }

  if (type === "close_day" || type === "open_day") {
    return { operation: { type, weekday } };
  }

  if (type === "set_day_slots") {
    if (!Array.isArray(candidate.slots)) {
      return { error: "Lista de horários inválida." };
    }
    return {
      operation: {
        type: "set_day_slots",
        weekday,
        slots: normalizeSlots(candidate.slots),
      },
    };
  }

  return { error: "Tipo de alteração de horário desconhecido." };
}

export function parseWeeklySlotOperations(input: {
  operation?: unknown;
  operations?: unknown;
}): { operations: WeeklySlotOperation[] } | { error: string } {
  const rawList =
    input.operations !== undefined
      ? input.operations
      : input.operation !== undefined
      ? [input.operation]
      : null;

  if (!Array.isArray(rawList) || rawList.length === 0) {
    return { error: "Nenhuma alteração de horário informada." };
  }

  if (rawList.length > MAX_BATCH_OPERATIONS) {
    return { error: "Muitas alterações de horário em uma única solicitação." };
  }

  const parsed: WeeklySlotOperation[] = [];
  for (const item of rawList) {
    const result = parseWeeklySlotOperation(item);
    if ("error" in result) {
      return result;
    }
    parsed.push(result.operation);
  }

  return { operations: parsed };
}

export function applyWeeklySlotOperation(
  currentWeekly: WeeklySlots,
  defaultSlots: string[],
  op: WeeklySlotOperation
): WeeklySlots {
  const next = cloneWeeklySlots(currentWeekly);
  const normalizedDefault = normalizeSlots(defaultSlots);
  const key = String(op.weekday);
  const currentDaySlots = slotsForWeekday(next, op.weekday, normalizedDefault);

  if (op.type === "remove_slot") {
    next[key] = currentDaySlots.filter((s) => s !== op.slot);
  } else if (op.type === "add_slot") {
    next[key] = normalizeSlots([...currentDaySlots, op.slot]);
  } else if (op.type === "close_day") {
    next[key] = [];
  } else if (op.type === "open_day") {
    next[key] = [...normalizedDefault];
  } else if (op.type === "set_day_slots") {
    next[key] = normalizeSlots(op.slots);
  }

  return next;
}

export function applyWeeklySlotOperations(
  currentWeekly: WeeklySlots,
  defaultSlots: string[],
  operations: WeeklySlotOperation[]
): WeeklySlots {
  return operations.reduce(
    (acc, op) => applyWeeklySlotOperation(acc, defaultSlots, op),
    cloneWeeklySlots(currentWeekly)
  );
}

export async function acquireWeeklySlotsLock(tx: {
  $executeRawUnsafe: (query: string, ...values: unknown[]) => Promise<unknown>;
}): Promise<void> {
  await tx.$executeRawUnsafe(
    `SELECT pg_advisory_xact_lock(hashtext($1))`,
    "studio_config_weekly_slots"
  );
}

export async function executeWeeklySlotsMutation(
  tx: WeeklySlotsMutationTx,
  input: { operation?: unknown; operations?: unknown }
): Promise<
  | ({ ok: true } & WeeklySlotsMutationResult)
  | { error: string; status: number }
> {
  const parsed = parseWeeklySlotOperations(input);
  if ("error" in parsed) {
    return { error: parsed.error, status: 400 };
  }

  if (tx.acquireLock) {
    await tx.acquireLock();
  }

  const row = await tx.findStudioConfigForUpdate();
  if (!row) {
    return {
      error: "Configuração do estúdio não encontrada.",
      status: 404,
    };
  }

  const defaultSlots = parseSlots(row.availableSlotsJson);
  const currentWeekly = parseWeeklySlots(row.weeklySlotsJson);
  const nextWeekly = applyWeeklySlotOperations(
    currentWeekly,
    defaultSlots,
    parsed.operations
  );

  await tx.updateWeeklySlotsJson(JSON.stringify(nextWeekly));

  return {
    ok: true,
    weeklySlots: nextWeekly,
    availableSlots: defaultSlots,
  };
}

export interface PersistBatchResponse {
  ok: boolean;
  status?: number;
  retryable?: boolean;
  error?: string;
  weeklySlots?: WeeklySlots;
  availableSlots?: string[];
}

export interface WeeklySlotsOptimisticSnapshot {
  weeklySlots: WeeklySlots;
  availableSlots: string[];
  isSaving: boolean;
  pendingCount: number;
  version: number;
}

export interface WeeklySlotsControllerOptions {
  persistBatch: (
    operations: WeeklySlotOperation[]
  ) => Promise<PersistBatchResponse>;
  onChange?: (snapshot: WeeklySlotsOptimisticSnapshot) => void;
  onSuccess?: (
    operations: WeeklySlotOperation[],
    snapshot: WeeklySlotsOptimisticSnapshot
  ) => void;
  onRollback?: (params: {
    error: string;
    failedOperations: WeeklySlotOperation[];
    status?: number;
    snapshot: WeeklySlotsOptimisticSnapshot;
  }) => void;
  maxRetries?: number;
  retryDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

export function isRetryableMutationFailure(
  status?: number,
  explicitRetryable?: boolean
): boolean {
  if (explicitRetryable !== undefined) return explicitRetryable;
  if (status === undefined || status === 0) return true; // network / timeout
  return status >= 500 || status === 408 || status === 429;
}

export class WeeklySlotsOptimisticController {
  private confirmedWeeklySlots: WeeklySlots = {};
  private availableSlots: string[] = [];
  private inFlightOps: WeeklySlotOperation[] = [];
  private queuedOps: WeeklySlotOperation[] = [];
  private version = 0;
  private flushing = false;
  private flushPromise: Promise<void> | null = null;
  private readonly options: WeeklySlotsControllerOptions;

  constructor(options: WeeklySlotsControllerOptions) {
    this.options = options;
  }

  getVersion(): number {
    return this.version;
  }

  hasPending(): boolean {
    return this.inFlightOps.length > 0 || this.queuedOps.length > 0;
  }

  getOptimisticWeeklySlots(): WeeklySlots {
    const allPending = [...this.inFlightOps, ...this.queuedOps];
    return applyWeeklySlotOperations(
      this.confirmedWeeklySlots,
      this.availableSlots,
      allPending
    );
  }

  getOptimisticWeekdaySlots(weekday: number): string[] {
    return slotsForWeekday(
      this.getOptimisticWeeklySlots(),
      weekday,
      this.availableSlots
    );
  }

  getSnapshot(): WeeklySlotsOptimisticSnapshot {
    return {
      weeklySlots: this.getOptimisticWeeklySlots(),
      availableSlots: [...this.availableSlots],
      isSaving: this.hasPending(),
      pendingCount: this.inFlightOps.length + this.queuedOps.length,
      version: this.version,
    };
  }

  syncFromServer(
    serverWeeklySlots: WeeklySlots,
    serverAvailableSlots: string[],
    loadStartVersion?: number
  ): WeeklySlotsOptimisticSnapshot {
    const normalizedAvailable = normalizeSlots(serverAvailableSlots);
    const normalizedWeekly = cloneWeeklySlots(serverWeeklySlots || {});

    const isStaleLoad =
      loadStartVersion !== undefined && loadStartVersion !== this.version;

    if (!this.hasPending() && !isStaleLoad) {
      this.confirmedWeeklySlots = normalizedWeekly;
      this.availableSlots = normalizedAvailable;
    } else if (this.availableSlots.length === 0 && normalizedAvailable.length > 0) {
      this.availableSlots = normalizedAvailable;
    }

    const snapshot = this.getSnapshot();
    this.options.onChange?.(snapshot);
    return snapshot;
  }

  enqueue(op: WeeklySlotOperation): boolean {
    const currentDaySlots = this.getOptimisticWeekdaySlots(op.weekday);
    const nextWeekly = applyWeeklySlotOperation(
      this.getOptimisticWeeklySlots(),
      this.availableSlots,
      op
    );
    const nextDaySlots = slotsForWeekday(
      nextWeekly,
      op.weekday,
      this.availableSlots
    );

    if (areStringArraysEqual(currentDaySlots, nextDaySlots)) {
      return false;
    }

    this.queuedOps.push(op);
    this.version += 1;
    this.options.onChange?.(this.getSnapshot());
    void this.startFlush();
    return true;
  }

  waitForIdle(): Promise<void> {
    return this.flushPromise ?? Promise.resolve();
  }

  private startFlush(): Promise<void> {
    if (this.flushing && this.flushPromise) {
      return this.flushPromise;
    }
    this.flushing = true;
    this.flushPromise = this.drainQueue().finally(() => {
      this.flushing = false;
      this.flushPromise = null;
    });
    return this.flushPromise;
  }

  private async executeWithRetry(
    batch: WeeklySlotOperation[]
  ): Promise<PersistBatchResponse> {
    const maxRetries = this.options.maxRetries ?? 1;
    const retryDelayMs = this.options.retryDelayMs ?? 450;
    const sleep = this.options.sleep ?? defaultSleep;

    let lastResponse: PersistBatchResponse = {
      ok: false,
      retryable: true,
      error: "Erro de comunicação com o servidor.",
    };

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        const res = await this.options.persistBatch(batch);
        if (res.ok) {
          return res;
        }
        lastResponse = res;
        if (
          attempt < maxRetries &&
          isRetryableMutationFailure(res.status, res.retryable)
        ) {
          await sleep(retryDelayMs * (attempt + 1));
          continue;
        }
        return lastResponse;
      } catch (err) {
        lastResponse = {
          ok: false,
          status: 0,
          retryable: true,
          error:
            err instanceof Error && err.message
              ? err.message
              : "Falha de conexão ao salvar horários.",
        };
        if (attempt < maxRetries) {
          await sleep(retryDelayMs * (attempt + 1));
          continue;
        }
        return lastResponse;
      }
    }

    return lastResponse;
  }

  private async drainQueue(): Promise<void> {
    while (this.queuedOps.length > 0) {
      const batch = this.queuedOps.splice(0, this.queuedOps.length);
      this.inFlightOps = batch;

      const result = await this.executeWithRetry(batch);

      if (result.ok && result.weeklySlots) {
        this.confirmedWeeklySlots = cloneWeeklySlots(result.weeklySlots);
        if (Array.isArray(result.availableSlots)) {
          this.availableSlots = normalizeSlots(result.availableSlots);
        }
        this.inFlightOps = [];
        this.version += 1;
        const snapshot = this.getSnapshot();
        this.options.onChange?.(snapshot);
        this.options.onSuccess?.(batch, snapshot);
      } else {
        let failedOperations = [...batch];
        this.inFlightOps = [];

        // On auth failure (401/403), queued operations cannot succeed either — roll them all back cleanly.
        if (result.status === 401 || result.status === 403) {
          failedOperations = [...failedOperations, ...this.queuedOps];
          this.queuedOps = [];
        }

        this.version += 1;
        const snapshot = this.getSnapshot();
        this.options.onChange?.(snapshot);
        this.options.onRollback?.({
          error:
            result.error ||
            "Não foi possível salvar os horários no banco de dados. Os horários foram restaurados.",
          failedOperations,
          status: result.status,
          snapshot,
        });
      }
    }
  }
}
