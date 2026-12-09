import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  assignSequentialOrders,
  buildServiceOrderUpdates,
  haveSameOrder,
  parseServiceOrderIds,
  reorderItems,
} from "@/lib/service-order";

describe("service-order — ordenação drag and drop do catálogo", () => {
  it("reordena itens corretamente sem mutar o array original", () => {
    const original = [
      { id: 1, name: "A", order: 1 },
      { id: 2, name: "B", order: 2 },
      { id: 3, name: "C", order: 3 },
    ];

    const movedDown = reorderItems(original, 0, 2);
    assert.deepEqual(
      movedDown.map((s) => s.id),
      [2, 3, 1]
    );
    assert.deepEqual(
      original.map((s) => s.id),
      [1, 2, 3]
    );

    const movedUp = reorderItems(original, 2, 0);
    assert.deepEqual(
      movedUp.map((s) => s.id),
      [3, 1, 2]
    );

    const outOfBounds = reorderItems(original, -1, 5);
    assert.deepEqual(
      outOfBounds.map((s) => s.id),
      [1, 2, 3]
    );
  });

  it("atribui ordens sequenciais (1..N) e compara ordenação", () => {
    const list = assignSequentialOrders([
      { id: 9, order: 5 },
      { id: 3, order: 1 },
      { id: 7, order: 2 },
    ]);
    assert.deepEqual(list, [
      { id: 9, order: 1 },
      { id: 3, order: 2 },
      { id: 7, order: 3 },
    ]);

    assert.equal(haveSameOrder(list, [{ id: 9 }, { id: 3 }, { id: 7 }]), true);
    assert.equal(haveSameOrder(list, [{ id: 3 }, { id: 9 }, { id: 7 }]), false);
  });

  it("valida payload de IDs únicos positivos em parseServiceOrderIds", () => {
    assert.deepEqual(parseServiceOrderIds([3, "1", 2]), [3, 1, 2]);
    assert.equal(parseServiceOrderIds([]), null);
    assert.equal(parseServiceOrderIds([1, 1]), null);
    assert.equal(parseServiceOrderIds([0, 2]), null);
    assert.equal(parseServiceOrderIds(["abc"]), null);
    assert.equal(parseServiceOrderIds(null), null);
  });

  it("gera updates ignorando IDs inexistentes e preservando novos serviços no fim", () => {
    const updates = buildServiceOrderUpdates([3, 999, 1], [1, 2, 3, 4]);
    assert.deepEqual(updates, [
      { id: 3, order: 1 },
      { id: 1, order: 2 },
      { id: 2, order: 3 },
      { id: 4, order: 4 },
    ]);
  });

  it("expõe reorder_services em /api/admin e ordena por order asc em /api/public", () => {
    const adminRoute = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/api/admin/route.ts"),
      "utf8"
    );
    const publicRoute = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/api/public/route.ts"),
      "utf8"
    );

    assert.match(adminRoute, /action\s*===\s*"reorder_services"/);
    assert.match(
      publicRoute,
      /orderBy:\s*\[\{\s*order:\s*"asc"\s*\},\s*\{\s*id:\s*"asc"\s*\}\]|ORDER BY "order" ASC,\s*"id" ASC/
    );
  });
});
