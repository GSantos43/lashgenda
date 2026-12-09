export function reorderItems<T>(
  items: readonly T[],
  fromIndex: number,
  toIndex: number
): T[] {
  const result = items.slice();
  if (
    !Number.isInteger(fromIndex) ||
    !Number.isInteger(toIndex) ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= result.length ||
    toIndex >= result.length ||
    fromIndex === toIndex
  ) {
    return result;
  }

  const [moved] = result.splice(fromIndex, 1);
  result.splice(toIndex, 0, moved);
  return result;
}

export function assignSequentialOrders<T extends { order?: number }>(
  items: readonly T[]
): Array<T & { order: number }> {
  return items.map((item, idx) => ({
    ...item,
    order: idx + 1,
  }));
}

export function parseServiceOrderIds(value: unknown): number[] | null {
  if (!Array.isArray(value) || value.length === 0) {
    return null;
  }

  const seen = new Set<number>();
  const ids: number[] = [];

  for (const item of value) {
    const parsed =
      typeof item === "number"
        ? item
        : typeof item === "string" && /^\d+$/.test(item.trim())
        ? Number(item.trim())
        : Number.NaN;

    if (!Number.isSafeInteger(parsed) || parsed <= 0 || seen.has(parsed)) {
      return null;
    }

    seen.add(parsed);
    ids.push(parsed);
  }

  return ids;
}

export function buildServiceOrderUpdates(
  orderedIds: readonly number[],
  existingIds: readonly number[]
): Array<{ id: number; order: number }> {
  const existingSet = new Set(existingIds);
  const included = new Set<number>();
  const finalIds: number[] = [];

  for (const id of orderedIds) {
    if (existingSet.has(id) && !included.has(id)) {
      included.add(id);
      finalIds.push(id);
    }
  }

  for (const id of existingIds) {
    if (!included.has(id)) {
      included.add(id);
      finalIds.push(id);
    }
  }

  return finalIds.map((id, idx) => ({
    id,
    order: idx + 1,
  }));
}

export function haveSameOrder(
  a: readonly { id?: number }[],
  b: readonly { id?: number }[]
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i].id !== b[i].id) return false;
  }
  return true;
}
