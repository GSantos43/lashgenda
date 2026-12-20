import crypto from "node:crypto";

export const LOYALTY_STAMPS_PER_REWARD = 5;
export const LOYALTY_TOKEN_TTL_DAYS = 7;
export const LOYALTY_TOKEN_TTL_MS = LOYALTY_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000;
export const CLIENT_LOYALTY_PHONE_STORAGE_KEY = "lashgenda:loyalty-phone:v1";

export type LoyaltyTokenStatus =
  | "pendente"
  | "resgatado"
  | "expirado"
  | "cancelado";

export type LoyaltyEventType =
  | "qr_stamp"
  | "manual_add"
  | "manual_remove"
  | "reward_redeemed"
  | "reward_refunded";

export interface LoyaltyCounters {
  loyaltyStampsTotal: number;
  loyaltyCurrentStamps: number;
  freeMaintenancesAvailable: number;
  freeMaintenancesRedeemed: number;
}

export interface LoyaltyCardVisualProgress {
  filledSlots: number;
  totalSlots: number;
  remainingForNextReward: number;
  isCardFullHighlight: boolean;
}

export function normalizeClientPhone(phone: string): string {
  const digits = (phone || "").replace(/\D/g, "");
  if (digits.startsWith("55") && digits.length >= 12) {
    return digits.slice(2);
  }
  return digits;
}

export function isValidBrazilianPhone(phone: string): boolean {
  const normalized = normalizeClientPhone(phone);
  return normalized.length === 10 || normalized.length === 11;
}

export function formatClientPhoneBR(phone: string): string {
  const d = normalizeClientPhone(phone);
  if (d.length === 11) {
    return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  }
  if (d.length === 10) {
    return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  }
  return phone;
}

export function maskClientPhone(phone: string): string {
  const d = normalizeClientPhone(phone);
  if (d.length === 11) {
    return `(${d.slice(0, 2)}) *****-${d.slice(7)}`;
  }
  if (d.length === 10) {
    return `(${d.slice(0, 2)}) ****-${d.slice(6)}`;
  }
  if (d.length >= 4) {
    return `****-${d.slice(-4)}`;
  }
  return "***";
}

export function getClientFirstName(name: string): string {
  const trimmed = (name || "").trim();
  if (!trimmed) return "";
  return trimmed.split(/\s+/)[0] || trimmed;
}

export function applyStampIncrement(
  state: LoyaltyCounters,
  count = 1
): { next: LoyaltyCounters; rewardsEarned: number } {
  const safeCount = Math.max(0, Math.floor(count));
  const totalInCycle = Math.max(0, state.loyaltyCurrentStamps) + safeCount;
  const rewardsEarned = Math.floor(totalInCycle / LOYALTY_STAMPS_PER_REWARD);
  const nextCurrent = totalInCycle % LOYALTY_STAMPS_PER_REWARD;

  return {
    rewardsEarned,
    next: {
      loyaltyStampsTotal: Math.max(0, state.loyaltyStampsTotal) + safeCount,
      loyaltyCurrentStamps: nextCurrent,
      freeMaintenancesAvailable:
        Math.max(0, state.freeMaintenancesAvailable) + rewardsEarned,
      freeMaintenancesRedeemed: Math.max(0, state.freeMaintenancesRedeemed),
    },
  };
}

export function applyStampDecrement(
  state: LoyaltyCounters
):
  | { ok: true; next: LoyaltyCounters; rewardRevoked: boolean }
  | { ok: false; error: string } {
  const current = Math.max(0, state.loyaltyCurrentStamps);
  const total = Math.max(0, state.loyaltyStampsTotal);
  const available = Math.max(0, state.freeMaintenancesAvailable);
  const redeemed = Math.max(0, state.freeMaintenancesRedeemed);

  if (current > 0) {
    return {
      ok: true,
      rewardRevoked: false,
      next: {
        loyaltyStampsTotal: Math.max(0, total - 1),
        loyaltyCurrentStamps: current - 1,
        freeMaintenancesAvailable: available,
        freeMaintenancesRedeemed: redeemed,
      },
    };
  }

  if (available > 0) {
    return {
      ok: true,
      rewardRevoked: true,
      next: {
        loyaltyStampsTotal: Math.max(0, total - 1),
        loyaltyCurrentStamps: LOYALTY_STAMPS_PER_REWARD - 1,
        freeMaintenancesAvailable: available - 1,
        freeMaintenancesRedeemed: redeemed,
      },
    };
  }

  return {
    ok: false,
    error: "A cliente não possui selos disponíveis para remover.",
  };
}

export function applyFreeMaintenanceRedemption(
  state: LoyaltyCounters
): { ok: true; next: LoyaltyCounters } | { ok: false; error: string } {
  const available = Math.max(0, state.freeMaintenancesAvailable);
  if (available <= 0) {
    return {
      ok: false,
      error: "Esta cliente não possui procedimento gratuito disponível para resgate.",
    };
  }

  return {
    ok: true,
    next: {
      loyaltyStampsTotal: Math.max(0, state.loyaltyStampsTotal),
      loyaltyCurrentStamps: Math.max(0, state.loyaltyCurrentStamps),
      freeMaintenancesAvailable: available - 1,
      freeMaintenancesRedeemed: Math.max(0, state.freeMaintenancesRedeemed) + 1,
    },
  };
}

export function getCardVisualProgress(
  state: LoyaltyCounters
): LoyaltyCardVisualProgress {
  const current = Math.max(
    0,
    Math.min(LOYALTY_STAMPS_PER_REWARD - 1, state.loyaltyCurrentStamps)
  );
  const available = Math.max(0, state.freeMaintenancesAvailable);

  if (current === 0 && available > 0) {
    return {
      filledSlots: LOYALTY_STAMPS_PER_REWARD,
      totalSlots: LOYALTY_STAMPS_PER_REWARD,
      remainingForNextReward: LOYALTY_STAMPS_PER_REWARD,
      isCardFullHighlight: true,
    };
  }

  return {
    filledSlots: current,
    totalSlots: LOYALTY_STAMPS_PER_REWARD,
    remainingForNextReward: LOYALTY_STAMPS_PER_REWARD - current,
    isCardFullHighlight: false,
  };
}

export function generateLoyaltyTokenString(): string {
  return crypto.randomBytes(18).toString("base64url");
}

export function computeTokenExpiresAt(now: Date = new Date()): Date {
  return new Date(now.getTime() + LOYALTY_TOKEN_TTL_MS);
}

export function isTokenExpired(
  token: { status: string; expiresAt: Date | string },
  now: Date = new Date()
): boolean {
  if (token.status === "expirado") return true;
  const expiresAtDate =
    token.expiresAt instanceof Date
      ? token.expiresAt
      : new Date(token.expiresAt);
  if (Number.isNaN(expiresAtDate.getTime())) return true;
  return expiresAtDate.getTime() <= now.getTime();
}

export function resolveEffectiveTokenStatus(
  token: { status: string; expiresAt: Date | string },
  now: Date = new Date()
): LoyaltyTokenStatus {
  if (token.status === "resgatado") return "resgatado";
  if (token.status === "cancelado") return "cancelado";
  if (isTokenExpired(token, now)) return "expirado";
  return "pendente";
}

export function buildLoyaltyRedeemPath(token: string): string {
  return `/fidelidade/resgatar/${encodeURIComponent(token)}`;
}

export function buildLoyaltyRedeemUrl(origin: string, token: string): string {
  const cleanOrigin = (origin || "").replace(/\/+$/, "");
  return `${cleanOrigin}${buildLoyaltyRedeemPath(token)}`;
}

export function buildLoyaltyQrWhatsappMessage(params: {
  clientName: string;
  serviceName?: string;
  redeemUrl: string;
}): string {
  const firstName = getClientFirstName(params.clientName);
  const greeting = firstName ? `Oi ${firstName}!` : "Oi!";
  const servicePart = params.serviceName?.trim()
    ? ` do seu atendimento (${params.serviceName.trim()})`
    : "";
  return `${greeting} ✨ Aqui está o link do seu carimbo no Cartão Fidelidade${servicePart}. Toque no link para preencher seu cartão:\n${params.redeemUrl}`;
}

export interface LoyaltyClientRecord extends LoyaltyCounters {
  id: number;
  phone: string;
  name: string;
}

export interface LoyaltyTokenRecord {
  id: number;
  token: string;
  clientId: number;
  clientPhone: string;
  appointmentId: number | null;
  serviceName: string;
  status: string;
  expiresAt: Date;
  redeemedAt: Date | null;
}

export interface RedeemLoyaltyTokenTx {
  findTokenByString: (
    token: string
  ) => Promise<(LoyaltyTokenRecord & { client: LoyaltyClientRecord }) | null>;
  markTokenExpired: (id: number) => Promise<unknown>;
  claimPendingToken: (id: number, redeemedAt: Date) => Promise<boolean>;
  updateClientCounters: (
    clientId: number,
    counters: LoyaltyCounters
  ) => Promise<LoyaltyClientRecord>;
  createLoyaltyEvent: (data: {
    clientId: number;
    type: LoyaltyEventType;
    deltaStamps: number;
    deltaRewards: number;
    appointmentId: number | null;
    tokenId: number | null;
    serviceName: string;
    note: string;
  }) => Promise<unknown>;
}

export type RedeemLoyaltyTokenResult =
  | {
      ok: true;
      client: LoyaltyClientRecord;
      rewardsEarned: number;
      tokenId: number;
      serviceName: string;
    }
  | {
      ok: false;
      status: number;
      code: "not_found" | "already_redeemed" | "expired" | "canceled";
      error: string;
      client?: LoyaltyClientRecord;
    };

export async function executeRedeemLoyaltyToken(
  tx: RedeemLoyaltyTokenTx,
  input: { token: string; now?: Date }
): Promise<RedeemLoyaltyTokenResult> {
  const cleanToken = (input.token || "").trim();
  if (!cleanToken) {
    return {
      ok: false,
      status: 400,
      code: "not_found",
      error: "QR Code inválido.",
    };
  }

  const now = input.now ?? new Date();
  const record = await tx.findTokenByString(cleanToken);
  if (!record) {
    return {
      ok: false,
      status: 404,
      code: "not_found",
      error: "QR Code não encontrado ou inválido.",
    };
  }

  if (record.status === "resgatado") {
    return {
      ok: false,
      status: 409,
      code: "already_redeemed",
      error: "Este QR Code já foi utilizado para carimbar o cartão.",
      client: record.client,
    };
  }

  if (record.status === "cancelado") {
    return {
      ok: false,
      status: 410,
      code: "canceled",
      error: "Este QR Code foi cancelado pela profissional.",
      client: record.client,
    };
  }

  if (isTokenExpired(record, now)) {
    if (record.status !== "expirado") {
      await tx.markTokenExpired(record.id);
    }
    return {
      ok: false,
      status: 410,
      code: "expired",
      error: "Este QR Code expirou (validade de 7 dias). Peça um novo à profissional.",
      client: record.client,
    };
  }

  const claimed = await tx.claimPendingToken(record.id, now);
  if (!claimed) {
    return {
      ok: false,
      status: 409,
      code: "already_redeemed",
      error: "Este QR Code já foi utilizado para carimbar o cartão.",
      client: record.client,
    };
  }

  const { next, rewardsEarned } = applyStampIncrement(record.client, 1);
  const updatedClient = await tx.updateClientCounters(record.client.id, next);

  await tx.createLoyaltyEvent({
    clientId: record.client.id,
    type: "qr_stamp",
    deltaStamps: 1,
    deltaRewards: rewardsEarned,
    appointmentId: record.appointmentId,
    tokenId: record.id,
    serviceName: record.serviceName || "",
    note:
      rewardsEarned > 0
        ? "Carimbo via QR Code — completou 5 atendimentos e ganhou 1 Procedimento Gratuito!"
        : "Carimbo via QR Code",
  });

  return {
    ok: true,
    client: updatedClient,
    rewardsEarned,
    tokenId: record.id,
    serviceName: record.serviceName,
  };
}

export interface AdjustClientStampsTx {
  findClientById: (id: number) => Promise<LoyaltyClientRecord | null>;
  updateClientCounters: (
    clientId: number,
    counters: LoyaltyCounters
  ) => Promise<LoyaltyClientRecord>;
  createLoyaltyEvent: (data: {
    clientId: number;
    type: LoyaltyEventType;
    deltaStamps: number;
    deltaRewards: number;
    appointmentId: number | null;
    tokenId: number | null;
    serviceName: string;
    note: string;
  }) => Promise<unknown>;
}

export async function executeAdjustClientStamps(
  tx: AdjustClientStampsTx,
  input: { clientId: number; delta: 1 | -1; note?: string }
): Promise<
  | { ok: true; client: LoyaltyClientRecord; rewardsDelta: number }
  | { ok: false; status: number; error: string }
> {
  const client = await tx.findClientById(input.clientId);
  if (!client) {
    return { ok: false, status: 404, error: "Cliente não encontrada." };
  }

  const cleanNote = (input.note || "").trim();

  if (input.delta === 1) {
    const { next, rewardsEarned } = applyStampIncrement(client, 1);
    const updated = await tx.updateClientCounters(client.id, next);
    await tx.createLoyaltyEvent({
      clientId: client.id,
      type: "manual_add",
      deltaStamps: 1,
      deltaRewards: rewardsEarned,
      appointmentId: null,
      tokenId: null,
      serviceName: "",
      note:
        cleanNote ||
        (rewardsEarned > 0
          ? "Selo adicionado manualmente — liberou 1 Procedimento Gratuito"
          : "Selo adicionado manualmente pela profissional"),
    });
    return { ok: true, client: updated, rewardsDelta: rewardsEarned };
  }

  const dec = applyStampDecrement(client);
  if (!dec.ok) {
    return { ok: false, status: 400, error: dec.error };
  }

  const updated = await tx.updateClientCounters(client.id, dec.next);
  await tx.createLoyaltyEvent({
    clientId: client.id,
    type: "manual_remove",
    deltaStamps: -1,
    deltaRewards: dec.rewardRevoked ? -1 : 0,
    appointmentId: null,
    tokenId: null,
    serviceName: "",
    note: cleanNote || "Selo removido manualmente pela profissional",
  });

  return {
    ok: true,
    client: updated,
    rewardsDelta: dec.rewardRevoked ? -1 : 0,
  };
}

export interface RedeemFreeMaintenanceTx {
  findClientById: (id: number) => Promise<LoyaltyClientRecord | null>;
  findAppointmentById?: (id: number) => Promise<{
    id: number;
    clientId: number | null;
    clientPhone: string;
    serviceName: string;
    status: string;
    loyaltyFreeMaintenanceUsed: boolean;
  } | null>;
  markAppointmentFreeMaintenance?: (id: number) => Promise<unknown>;
  cancelPendingTokensForAppointment?: (appointmentId: number) => Promise<unknown>;
  updateClientCounters: (
    clientId: number,
    counters: LoyaltyCounters
  ) => Promise<LoyaltyClientRecord>;
  createLoyaltyEvent: (data: {
    clientId: number;
    type: LoyaltyEventType;
    deltaStamps: number;
    deltaRewards: number;
    appointmentId: number | null;
    tokenId: number | null;
    serviceName: string;
    note: string;
  }) => Promise<unknown>;
}

export async function executeRedeemFreeMaintenance(
  tx: RedeemFreeMaintenanceTx,
  input: { clientId: number; appointmentId?: number | null; note?: string }
): Promise<
  | { ok: true; client: LoyaltyClientRecord; appointmentUpdated: boolean }
  | { ok: false; status: number; error: string }
> {
  const client = await tx.findClientById(input.clientId);
  if (!client) {
    return { ok: false, status: 404, error: "Cliente não encontrada." };
  }

  let appointmentServiceName = "";
  let appointmentUpdated = false;
  const targetAppointmentId =
    typeof input.appointmentId === "number" && input.appointmentId > 0
      ? input.appointmentId
      : null;

  if (targetAppointmentId && tx.findAppointmentById) {
    const appt = await tx.findAppointmentById(targetAppointmentId);
    if (!appt) {
      return { ok: false, status: 404, error: "Agendamento não encontrado." };
    }
    if (appt.status === "cancelado") {
      return {
        ok: false,
        status: 400,
        error: "Não é possível aplicar procedimento gratuito em um agendamento cancelado.",
      };
    }
    if (appt.loyaltyFreeMaintenanceUsed) {
      return {
        ok: false,
        status: 409,
        error: "O procedimento gratuito já foi aplicado neste agendamento.",
      };
    }
    const apptPhone = normalizeClientPhone(appt.clientPhone);
    if (
      appt.clientId !== null &&
      appt.clientId !== client.id &&
      apptPhone !== client.phone
    ) {
      return {
        ok: false,
        status: 400,
        error: "Este agendamento pertence a outra cliente.",
      };
    }
    appointmentServiceName = appt.serviceName;
  }

  const redemption = applyFreeMaintenanceRedemption(client);
  if (!redemption.ok) {
    return { ok: false, status: 400, error: redemption.error };
  }

  const updatedClient = await tx.updateClientCounters(
    client.id,
    redemption.next
  );

  if (targetAppointmentId && tx.markAppointmentFreeMaintenance) {
    await tx.markAppointmentFreeMaintenance(targetAppointmentId);
    if (tx.cancelPendingTokensForAppointment) {
      await tx.cancelPendingTokensForAppointment(targetAppointmentId);
    }
    appointmentUpdated = true;
  }

  const cleanNote = (input.note || "").trim();
  await tx.createLoyaltyEvent({
    clientId: client.id,
    type: "reward_redeemed",
    deltaStamps: 0,
    deltaRewards: -1,
    appointmentId: targetAppointmentId,
    tokenId: null,
    serviceName: appointmentServiceName,
    note:
      cleanNote ||
      (targetAppointmentId
        ? "Procedimento gratuito aplicado no agendamento (R$ 0,00)"
        : "Procedimento gratuito resgatado no painel"),
  });

  return {
    ok: true,
    client: updatedClient,
    appointmentUpdated,
  };
}

function normalizeSearchText(value: string): string {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export interface SearchableClientItem {
  id: number;
  name: string;
  phone: string;
  freeMaintenancesAvailable: number;
  loyaltyCurrentStamps: number;
  loyaltyStampsTotal: number;
  appointmentsCount?: number;
}

export function filterAndSortClients<T extends SearchableClientItem>(
  clients: T[],
  options: { query?: string; onlyWithReward?: boolean } = {}
): T[] {
  const rawQuery = (options.query || "").trim();
  const normalizedQuery = normalizeSearchText(rawQuery);
  const queryDigits = rawQuery.replace(/\D/g, "");

  return clients
    .filter((client) => {
      if (options.onlyWithReward && client.freeMaintenancesAvailable <= 0) {
        return false;
      }
      if (!normalizedQuery && !queryDigits) return true;
      const matchesName =
        normalizedQuery.length > 0 &&
        normalizeSearchText(client.name).includes(normalizedQuery);
      const matchesPhone =
        queryDigits.length > 0 &&
        normalizeClientPhone(client.phone).includes(queryDigits);
      return matchesName || matchesPhone;
    })
    .sort((a, b) => {
      const byName = a.name.trim().localeCompare(b.name.trim(), "pt-BR", {
        sensitivity: "base",
      });
      if (byName !== 0) return byName;
      return a.id - b.id;
    });
}
