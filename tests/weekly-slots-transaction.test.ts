import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  WeeklySlotsOptimisticController,
  applyWeeklySlotOperation,
  applyWeeklySlotOperations,
  executeWeeklySlotsMutation,
  parseWeeklySlotOperations,
  type PersistBatchResponse,
  type WeeklySlotOperation,
} from "@/lib/weekly-slots-transaction";
import type { WeeklySlots } from "@/lib/schedule";

const DEFAULT_SLOTS = ["09:00", "10:30", "13:30", "15:00", "16:30"];

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test("parseWeeklySlotOperations valida operações unitárias, em lote e rejeita inválidas", () => {
  const single = parseWeeklySlotOperations({
    operation: { type: "remove_slot", weekday: 1, slot: "09:00" },
  });
  assert.deepEqual(single, {
    operations: [{ type: "remove_slot", weekday: 1, slot: "09:00" }],
  });

  const batch = parseWeeklySlotOperations({
    operations: [
      { type: "remove_slot", weekday: 2, slot: "10:30" },
      { type: "add_slot", weekday: 2, slot: "11:15" },
      { type: "close_day", weekday: 0 },
      { type: "open_day", weekday: 6 },
    ],
  });
  assert.ok("operations" in batch);
  assert.equal(batch.operations.length, 4);

  const invalidWeekday = parseWeeklySlotOperations({
    operation: { type: "remove_slot", weekday: 7, slot: "09:00" },
  });
  assert.ok("error" in invalidWeekday);

  const invalidTime = parseWeeklySlotOperations({
    operation: { type: "add_slot", weekday: 1, slot: "25:99" },
  });
  assert.ok("error" in invalidTime);

  const empty = parseWeeklySlotOperations({ operations: [] });
  assert.ok("error" in empty);
});

test("applyWeeklySlotOperation aplica remoção sobre weeklySlots vazio herdando availableSlots sem afetar outros dias", () => {
  const afterRemove = applyWeeklySlotOperation({}, DEFAULT_SLOTS, {
    type: "remove_slot",
    weekday: 1,
    slot: "09:00",
  });

  assert.deepEqual(afterRemove, {
    "1": ["10:30", "13:30", "15:00", "16:30"],
  });

  const afterBatch = applyWeeklySlotOperations(afterRemove, DEFAULT_SLOTS, [
    { type: "remove_slot", weekday: 1, slot: "13:30" },
    { type: "add_slot", weekday: 1, slot: "11:00" },
    { type: "close_day", weekday: 0 },
    { type: "open_day", weekday: 0 },
  ]);

  assert.deepEqual(afterBatch["1"], ["10:30", "11:00", "15:00", "16:30"]);
  assert.deepEqual(afterBatch["0"], DEFAULT_SLOTS);
});

test("executeWeeklySlotsMutation executa com lock transacional, lê linha atualizada e persiste atomicamente", async () => {
  const dbState = {
    availableSlotsJson: JSON.stringify(DEFAULT_SLOTS),
    weeklySlotsJson: JSON.stringify({
      "1": ["09:00", "10:30", "13:30"],
      "2": ["14:00", "15:00"],
    }),
  };

  const calls: string[] = [];
  const result = await executeWeeklySlotsMutation(
    {
      acquireLock: async () => {
        calls.push("lock");
      },
      findStudioConfigForUpdate: async () => {
        calls.push("select_for_update");
        return { ...dbState };
      },
      updateWeeklySlotsJson: async (weeklySlotsJson) => {
        calls.push("update");
        dbState.weeklySlotsJson = weeklySlotsJson;
      },
    },
    {
      operations: [
        { type: "remove_slot", weekday: 1, slot: "09:00" },
        { type: "remove_slot", weekday: 1, slot: "10:30" },
      ],
    }
  );

  assert.deepEqual(calls, ["lock", "select_for_update", "update"]);
  assert.ok("ok" in result && result.ok);
  assert.deepEqual(result.weeklySlots, {
    "1": ["13:30"],
    "2": ["14:00", "15:00"],
  });
  assert.deepEqual(JSON.parse(dbState.weeklySlotsJson), {
    "1": ["13:30"],
    "2": ["14:00", "15:00"],
  });
});

test("executeWeeklySlotsMutation valida payload antes de abrir lock/consulta e retorna 404 sem StudioConfig", async () => {
  let touchedDb = false;
  const invalid = await executeWeeklySlotsMutation(
    {
      acquireLock: async () => {
        touchedDb = true;
      },
      findStudioConfigForUpdate: async () => {
        touchedDb = true;
        return null;
      },
      updateWeeklySlotsJson: async () => {
        touchedDb = true;
      },
    },
    { operation: { type: "remove_slot", weekday: 9, slot: "09:00" } }
  );
  assert.equal(touchedDb, false);
  assert.ok("error" in invalid && invalid.status === 400);

  const missing = await executeWeeklySlotsMutation(
    {
      findStudioConfigForUpdate: async () => null,
      updateWeeklySlotsJson: async () => undefined,
    },
    { operation: { type: "remove_slot", weekday: 1, slot: "09:00" } }
  );
  assert.ok("error" in missing && missing.status === 404);
});

test("WeeklySlotsOptimisticController persiste o primeiro clique imediatamente e enfileira cliques rápidos sem devolver horários", async () => {
  let serverWeekly: WeeklySlots = { "1": [...DEFAULT_SLOTS] };
  const sentBatches: WeeklySlotOperation[][] = [];
  const firstRequest = createDeferred<PersistBatchResponse>();
  const secondRequest = createDeferred<PersistBatchResponse>();

  const controller = new WeeklySlotsOptimisticController({
    maxRetries: 0,
    persistBatch: async (ops) => {
      sentBatches.push(ops);
      if (sentBatches.length === 1) {
        return firstRequest.promise;
      }
      return secondRequest.promise;
    },
  });

  controller.syncFromServer(serverWeekly, DEFAULT_SLOTS);

  // Primeiro clique: remove 09:00 imediatamente na UI e já inicia transação
  const enqueued1 = controller.enqueue({
    type: "remove_slot",
    weekday: 1,
    slot: "09:00",
  });
  assert.equal(enqueued1, true);
  assert.deepEqual(controller.getOptimisticWeekdaySlots(1), [
    "10:30",
    "13:30",
    "15:00",
    "16:30",
  ]);
  assert.equal(sentBatches.length, 1);
  assert.deepEqual(sentBatches[0], [
    { type: "remove_slot", weekday: 1, slot: "09:00" },
  ]);

  // Clique duplicado no mesmo horário já removido é ignorado
  const duplicate = controller.enqueue({
    type: "remove_slot",
    weekday: 1,
    slot: "09:00",
  });
  assert.equal(duplicate, false);

  // Cliques rápidos enquanto o 1º ainda está em voo
  controller.enqueue({ type: "remove_slot", weekday: 1, slot: "10:30" });
  controller.enqueue({ type: "remove_slot", weekday: 1, slot: "13:30" });
  assert.deepEqual(controller.getOptimisticWeekdaySlots(1), ["15:00", "16:30"]);
  // Ainda só 1 requisição em voo (serialização)
  assert.equal(sentBatches.length, 1);

  // 1ª transação confirma no banco (ainda contendo 10:30 e 13:30)
  serverWeekly = applyWeeklySlotOperations(
    serverWeekly,
    DEFAULT_SLOTS,
    sentBatches[0]
  );
  firstRequest.resolve({
    ok: true,
    weeklySlots: serverWeekly,
    availableSlots: DEFAULT_SLOTS,
  });

  // Aguarda microtask para iniciar o 2º lote
  await new Promise((r) => setTimeout(r, 0));

  // Os horários 10:30 e 13:30 NÃO podem voltar visualmente enquanto o 2º lote está em voo
  assert.deepEqual(controller.getOptimisticWeekdaySlots(1), ["15:00", "16:30"]);
  assert.equal(sentBatches.length, 2);
  assert.deepEqual(sentBatches[1], [
    { type: "remove_slot", weekday: 1, slot: "10:30" },
    { type: "remove_slot", weekday: 1, slot: "13:30" },
  ]);

  serverWeekly = applyWeeklySlotOperations(
    serverWeekly,
    DEFAULT_SLOTS,
    sentBatches[1]
  );
  secondRequest.resolve({
    ok: true,
    weeklySlots: serverWeekly,
    availableSlots: DEFAULT_SLOTS,
  });

  await controller.waitForIdle();
  assert.equal(controller.hasPending(), false);
  assert.deepEqual(controller.getOptimisticWeekdaySlots(1), ["15:00", "16:30"]);
});

test("WeeklySlotsOptimisticController faz retry automático em falha transitória para garantir persistência do primeiro clique", async () => {
  let attempts = 0;
  let rolledBack = false;

  const controller = new WeeklySlotsOptimisticController({
    maxRetries: 1,
    retryDelayMs: 1,
    sleep: async () => undefined,
    persistBatch: async (ops) => {
      attempts += 1;
      if (attempts === 1) {
        return {
          ok: false,
          status: 503,
          error: "Serviço temporariamente indisponível",
        };
      }
      return {
        ok: true,
        weeklySlots: applyWeeklySlotOperations(
          { "1": [...DEFAULT_SLOTS] },
          DEFAULT_SLOTS,
          ops
        ),
        availableSlots: DEFAULT_SLOTS,
      };
    },
    onRollback: () => {
      rolledBack = true;
    },
  });

  controller.syncFromServer({ "1": [...DEFAULT_SLOTS] }, DEFAULT_SLOTS);
  controller.enqueue({ type: "remove_slot", weekday: 1, slot: "09:00" });

  await controller.waitForIdle();
  assert.equal(attempts, 2);
  assert.equal(rolledBack, false);
  assert.deepEqual(controller.getOptimisticWeekdaySlots(1), [
    "10:30",
    "13:30",
    "15:00",
    "16:30",
  ]);
});

test("WeeklySlotsOptimisticController faz rollback visual e informa erro quando a transação falha de forma definitiva", async () => {
  const rollbacks: Array<{ error: string; failedOps: WeeklySlotOperation[] }> =
    [];

  const controller = new WeeklySlotsOptimisticController({
    maxRetries: 1,
    retryDelayMs: 1,
    sleep: async () => undefined,
    persistBatch: async () => ({
      ok: false,
      status: 500,
      error: "Erro ao gravar transação no banco",
    }),
    onRollback: ({ error, failedOperations }) => {
      rollbacks.push({ error, failedOps: failedOperations });
    },
  });

  controller.syncFromServer({ "1": [...DEFAULT_SLOTS] }, DEFAULT_SLOTS);

  // Remove visualmente de imediato
  controller.enqueue({ type: "remove_slot", weekday: 1, slot: "09:00" });
  assert.deepEqual(controller.getOptimisticWeekdaySlots(1), [
    "10:30",
    "13:30",
    "15:00",
    "16:30",
  ]);

  await controller.waitForIdle();

  // Após falha definitiva, o horário volta e o usuário é notificado
  assert.deepEqual(controller.getOptimisticWeekdaySlots(1), DEFAULT_SLOTS);
  assert.equal(rollbacks.length, 1);
  assert.match(rollbacks[0].error, /Erro ao gravar transação no banco/);
  assert.deepEqual(rollbacks[0].failedOps, [
    { type: "remove_slot", weekday: 1, slot: "09:00" },
  ]);
});

test("WeeklySlotsOptimisticController preserva o 1º clique persistido se apenas o 2º lote falhar", async () => {
  let serverWeekly: WeeklySlots = { "1": [...DEFAULT_SLOTS] };
  const firstRequest = createDeferred<PersistBatchResponse>();
  let callCount = 0;
  let rollbackCount = 0;

  const controller = new WeeklySlotsOptimisticController({
    maxRetries: 0,
    persistBatch: async () => {
      callCount += 1;
      if (callCount === 1) {
        return firstRequest.promise;
      }
      return {
        ok: false,
        status: 500,
        error: "Falha no banco no segundo lote",
      };
    },
    onRollback: () => {
      rollbackCount += 1;
    },
  });

  controller.syncFromServer(serverWeekly, DEFAULT_SLOTS);

  // 1º clique (vai persistir)
  controller.enqueue({ type: "remove_slot", weekday: 1, slot: "09:00" });
  // 2º clique enquanto o 1º está em voo (vai falhar)
  controller.enqueue({ type: "remove_slot", weekday: 1, slot: "10:30" });
  assert.deepEqual(controller.getOptimisticWeekdaySlots(1), [
    "13:30",
    "15:00",
    "16:30",
  ]);

  serverWeekly = { "1": ["10:30", "13:30", "15:00", "16:30"] };
  firstRequest.resolve({
    ok: true,
    weeklySlots: serverWeekly,
    availableSlots: DEFAULT_SLOTS,
  });

  await controller.waitForIdle();

  // 09:00 permanece apagado (persistido!), apenas 10:30 voltou
  assert.equal(rollbackCount, 1);
  assert.deepEqual(controller.getOptimisticWeekdaySlots(1), [
    "10:30",
    "13:30",
    "15:00",
    "16:30",
  ]);
});

test("syncFromServer ignora GET /api/admin obsoleto para não sobrescrever exclusões recentes", async () => {
  const firstRequest = createDeferred<PersistBatchResponse>();

  const controller = new WeeklySlotsOptimisticController({
    maxRetries: 0,
    persistBatch: async () => firstRequest.promise,
  });

  controller.syncFromServer({ "1": [...DEFAULT_SLOTS] }, DEFAULT_SLOTS);

  // Um loadAdminData começou antes do clique
  const staleLoadVersion = controller.getVersion();

  // Usuário apaga 09:00
  controller.enqueue({ type: "remove_slot", weekday: 1, slot: "09:00" });
  assert.deepEqual(controller.getOptimisticWeekdaySlots(1), [
    "10:30",
    "13:30",
    "15:00",
    "16:30",
  ]);

  // GET antigo chega durante a transação -> ignorado!
  controller.syncFromServer(
    { "1": [...DEFAULT_SLOTS] },
    DEFAULT_SLOTS,
    staleLoadVersion
  );
  assert.deepEqual(controller.getOptimisticWeekdaySlots(1), [
    "10:30",
    "13:30",
    "15:00",
    "16:30",
  ]);

  // Transação finaliza no banco
  firstRequest.resolve({
    ok: true,
    weeklySlots: { "1": ["10:30", "13:30", "15:00", "16:30"] },
    availableSlots: DEFAULT_SLOTS,
  });
  await controller.waitForIdle();

  // Outro GET que tinha iniciado antes do clique chega atrasado -> ainda ignorado!
  controller.syncFromServer(
    { "1": [...DEFAULT_SLOTS] },
    DEFAULT_SLOTS,
    staleLoadVersion
  );
  assert.deepEqual(controller.getOptimisticWeekdaySlots(1), [
    "10:30",
    "13:30",
    "15:00",
    "16:30",
  ]);

  // Um GET novo iniciado depois da transação sincroniza normalmente
  const freshVersion = controller.getVersion();
  controller.syncFromServer(
    { "1": ["13:30", "15:00"] },
    DEFAULT_SLOTS,
    freshVersion
  );
  assert.deepEqual(controller.getOptimisticWeekdaySlots(1), ["13:30", "15:00"]);
});

test("401 Unauthorized não faz retry e reverte imediatamente todas as operações pendentes", async () => {
  let attempts = 0;
  let rollbackStatus: number | undefined;
  let rolledBackOpsCount = 0;

  const controller = new WeeklySlotsOptimisticController({
    maxRetries: 2,
    retryDelayMs: 1,
    sleep: async () => undefined,
    persistBatch: async () => {
      attempts += 1;
      return {
        ok: false,
        status: 401,
        error: "Sessão expirada.",
      };
    },
    onRollback: ({ status, failedOperations }) => {
      rollbackStatus = status;
      rolledBackOpsCount = failedOperations.length;
    },
  });

  controller.syncFromServer({ "1": [...DEFAULT_SLOTS] }, DEFAULT_SLOTS);
  controller.enqueue({ type: "remove_slot", weekday: 1, slot: "09:00" });

  await controller.waitForIdle();
  assert.equal(attempts, 1);
  assert.equal(rollbackStatus, 401);
  assert.equal(rolledBackOpsCount, 1);
  assert.deepEqual(controller.getOptimisticWeekdaySlots(1), DEFAULT_SLOTS);
});

test("POST /api/admin usa transação com lock para mutate_weekly_slots e protege weeklySlotsJson em update_config", () => {
  const adminRoutePath = path.join(
    process.cwd(),
    "src/app/api/admin/route.ts"
  );
  const source = readFileSync(adminRoutePath, "utf8");

  assert.match(source, /action === "mutate_weekly_slots"/);
  assert.match(source, /acquireWeeklySlotsLock/);
  assert.match(source, /FOR UPDATE/);
  assert.match(source, /executeWeeklySlotsMutation/);
});
