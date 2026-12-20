import os from "node:os";
import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  computeTokenExpiresAt,
  generateLoyaltyTokenString,
  isTokenExpired,
  isValidBrazilianPhone,
  normalizeClientPhone,
  resolveEffectiveTokenStatus,
} from "@/lib/loyalty";

type PrismaTx = Prisma.TransactionClient | PrismaClient;

export interface SerializedLoyaltyToken {
  id: number;
  token: string;
  clientId: number;
  clientPhone: string;
  clientName: string;
  appointmentId: number | null;
  serviceName: string;
  status: string;
  expiresAt: string;
  redeemedAt: string | null;
  createdAt: string;
  redeemOrigin?: string;
}

export function getLanIpv4Address(): string | null {
  const ifaces = os.networkInterfaces();
  const candidates: Array<{ name: string; address: string; priority: number }> =
    [];

  for (const [name, entries] of Object.entries(ifaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family !== "IPv4" || entry.internal) continue;
      const addr = entry.address;
      const isDockerOrVirtual =
        /^(docker|br-|veth|virbr|tun|tap|tailscale)/i.test(name) ||
        /^172\.(1[6-9]|2\d|3[0-1])\./.test(addr);
      const isPrivateLan =
        addr.startsWith("192.168.") || addr.startsWith("10.");
      const priority = isDockerOrVirtual ? 3 : isPrivateLan ? 1 : 2;
      candidates.push({ name, address: addr, priority });
    }
  }

  candidates.sort((a, b) => a.priority - b.priority);
  return candidates[0]?.address || null;
}

/**
 * When running locally on localhost/127.0.0.1, resolves the machine's LAN IPv4
 * origin (e.g. http://192.168.0.105:3000) so QR Codes scanned by a phone on the
 * same Wi-Fi work even if the admin panel was opened via localhost.
 * On real production domains, returns undefined so window.location.origin is used.
 */
export function resolveQrRedeemOrigin(requestUrl?: string): string | undefined {
  if (!requestUrl) return undefined;
  try {
    const parsed = new URL(requestUrl);
    const host = parsed.hostname.toLowerCase();
    const isLocalhost =
      host === "localhost" || host === "127.0.0.1" || host === "::1";
    if (!isLocalhost) return undefined;

    const lanIp = getLanIpv4Address();
    if (!lanIp) return undefined;
    const portSuffix = parsed.port ? `:${parsed.port}` : "";
    return `${parsed.protocol}//${lanIp}${portSuffix}`;
  } catch {
    return undefined;
  }
}

export function serializeLoyaltyToken(
  row: {
    id: number;
    token: string;
    clientId: number;
    clientPhone: string;
    appointmentId: number | null;
    serviceName: string;
    status: string;
    expiresAt: Date;
    redeemedAt: Date | null;
    createdAt: Date;
    client?: { name: string } | null;
  },
  redeemOrigin?: string
): SerializedLoyaltyToken {
  return {
    id: row.id,
    token: row.token,
    clientId: row.clientId,
    clientPhone: row.clientPhone,
    clientName: row.client?.name || "",
    appointmentId: row.appointmentId,
    serviceName: row.serviceName,
    status: resolveEffectiveTokenStatus(row),
    expiresAt: row.expiresAt.toISOString(),
    redeemedAt: row.redeemedAt ? row.redeemedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    ...(redeemOrigin ? { redeemOrigin } : {}),
  };
}

export async function upsertClientByPhone(
  tx: PrismaTx,
  input: {
    phone: string;
    name: string;
    address?: string;
    notes?: string;
  }
) {
  const normalized = normalizeClientPhone(input.phone);
  if (!isValidBrazilianPhone(normalized)) {
    return null;
  }

  const cleanName = (input.name || "").trim();
  const cleanAddress = (input.address || "").trim();
  const cleanNotes = (input.notes || "").trim();

  const existing = await tx.client.findUnique({
    where: { phone: normalized },
  });

  if (existing) {
    const updateData: Prisma.ClientUpdateInput = {};
    if (cleanName && cleanName !== existing.name) {
      updateData.name = cleanName;
    }
    if (cleanAddress && cleanAddress !== existing.address) {
      updateData.address = cleanAddress;
    }
    if (cleanNotes && cleanNotes !== existing.notes) {
      updateData.notes = cleanNotes;
    }

    if (Object.keys(updateData).length === 0) {
      return existing;
    }

    return tx.client.update({
      where: { id: existing.id },
      data: updateData,
    });
  }

  return tx.client.create({
    data: {
      phone: normalized,
      name: cleanName || "Cliente",
      address: cleanAddress,
      notes: cleanNotes,
    },
  });
}

export interface ClientSyncReport {
  createdClients: number;
  linkedAppointments: number;
  skippedInvalidPhoneAppointments: number;
}

/**
 * Ensures every legacy Appointment with a valid WhatsApp phone has a corresponding
 * Client row (starting at 0/5 stamps) and links Appointment.clientId.
 */
export async function syncClientsFromAppointments(): Promise<ClientSyncReport> {
  const unlinked = await prisma.appointment.findMany({
    where: {
      clientId: null,
      clientPhone: { not: "" },
    },
    select: {
      id: true,
      clientName: true,
      clientPhone: true,
      clientAddress: true,
      clientNotes: true,
      createdAt: true,
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });

  if (unlinked.length === 0) {
    return {
      createdClients: 0,
      linkedAppointments: 0,
      skippedInvalidPhoneAppointments: 0,
    };
  }

  const grouped = new Map<
    string,
    {
      name: string;
      address: string;
      notes: string;
      appointmentIds: number[];
    }
  >();

  let skippedInvalidPhoneAppointments = 0;

  for (const appt of unlinked) {
    const norm = normalizeClientPhone(appt.clientPhone);
    if (!isValidBrazilianPhone(norm)) {
      skippedInvalidPhoneAppointments += 1;
      continue;
    }

    const existing = grouped.get(norm);
    if (!existing) {
      grouped.set(norm, {
        name: appt.clientName.trim() || "Cliente",
        address: appt.clientAddress.trim(),
        notes: appt.clientNotes.trim(),
        appointmentIds: [appt.id],
      });
    } else {
      existing.appointmentIds.push(appt.id);
      if (!existing.address && appt.clientAddress.trim()) {
        existing.address = appt.clientAddress.trim();
      }
      if (!existing.notes && appt.clientNotes.trim()) {
        existing.notes = appt.clientNotes.trim();
      }
    }
  }

  let createdClients = 0;
  let linkedAppointments = 0;

  for (const [phone, data] of grouped.entries()) {
    const existingClient = await prisma.client.findUnique({ where: { phone } });
    let clientId: number;

    if (existingClient) {
      clientId = existingClient.id;
      const patch: Prisma.ClientUpdateInput = {};
      if (!existingClient.address && data.address) {
        patch.address = data.address;
      }
      if (!existingClient.notes && data.notes) {
        patch.notes = data.notes;
      }
      if (Object.keys(patch).length > 0) {
        await prisma.client.update({ where: { id: clientId }, data: patch });
      }
    } else {
      const created = await prisma.client.create({
        data: {
          phone,
          name: data.name,
          address: data.address,
          notes: data.notes,
        },
      });
      clientId = created.id;
      createdClients += 1;
    }

    const linked = await prisma.appointment.updateMany({
      where: { id: { in: data.appointmentIds }, clientId: null },
      data: { clientId },
    });
    linkedAppointments += linked.count;
  }

  return {
    createdClients,
    linkedAppointments,
    skippedInvalidPhoneAppointments,
  };
}

/**
 * On-demand detector for public lookups (/fidelidade, /agendar?consultar=1):
 * if a phone is not in Client yet but has legacy Appointments, automatically
 * creates the Client record and links those Appointments.
 */
export async function ensureClientFromAppointmentsByPhone(rawPhone: string) {
  const normalized = normalizeClientPhone(rawPhone);
  if (!isValidBrazilianPhone(normalized)) return null;

  const existing = await prisma.client.findUnique({
    where: { phone: normalized },
  });
  if (existing) return existing;

  const candidatePhones = Array.from(
    new Set([normalized, `55${normalized}`])
  );
  const matchingAppointments = await prisma.appointment.findMany({
    where: { clientPhone: { in: candidatePhones } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      clientName: true,
      clientAddress: true,
      clientNotes: true,
    },
  });

  if (matchingAppointments.length === 0) return null;

  const latest = matchingAppointments[0];
  const bestAddress =
    matchingAppointments.find((a) => a.clientAddress.trim())?.clientAddress.trim() ||
    "";
  const bestNotes =
    matchingAppointments.find((a) => a.clientNotes.trim())?.clientNotes.trim() ||
    "";

  const client = await prisma.client.upsert({
    where: { phone: normalized },
    create: {
      phone: normalized,
      name: latest.clientName.trim() || "Cliente",
      address: bestAddress,
      notes: bestNotes,
    },
    update: {},
  });

  await prisma.appointment.updateMany({
    where: {
      id: { in: matchingAppointments.map((a) => a.id) },
      clientId: null,
    },
    data: { clientId: client.id },
  });

  return client;
}

export async function ensureOrCreateAppointmentLoyaltyToken(
  tx: PrismaTx,
  appointmentId: number,
  now: Date = new Date()
): Promise<
  | {
      ok: true;
      token: SerializedLoyaltyToken;
      created: boolean;
      alreadyRedeemed: boolean;
    }
  | { ok: false; status: number; error: string }
> {
  const appt = await tx.appointment.findUnique({
    where: { id: appointmentId },
    include: {
      client: true,
      loyaltyTokens: {
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!appt) {
    return { ok: false, status: 404, error: "Agendamento não encontrado." };
  }

  if (appt.status !== "concluido") {
    return {
      ok: false,
      status: 400,
      error: "Conclua o atendimento antes de gerar o QR Code fidelidade.",
    };
  }

  if (appt.loyaltyFreeMaintenanceUsed) {
    return {
      ok: false,
      status: 400,
      error:
        "Este atendimento usou Procedimento Gratuito e não gera um novo carimbo no cartão.",
    };
  }

  let client = appt.client;
  if (!client) {
    client = await upsertClientByPhone(tx, {
      phone: appt.clientPhone,
      name: appt.clientName,
      address: appt.clientAddress,
      notes: appt.clientNotes,
    });
    if (!client) {
      return {
        ok: false,
        status: 400,
        error:
          "Este atendimento não possui um WhatsApp válido cadastrado para gerar o QR Code.",
      };
    }
    await tx.appointment.update({
      where: { id: appt.id },
      data: { clientId: client.id },
    });
  }

  const redeemed = appt.loyaltyTokens.find((t) => t.status === "resgatado");
  if (redeemed) {
    return {
      ok: true,
      created: false,
      alreadyRedeemed: true,
      token: serializeLoyaltyToken({ ...redeemed, client }),
    };
  }

  const pendingTokens = appt.loyaltyTokens.filter((t) => t.status === "pendente");
  for (const pt of pendingTokens) {
    if (isTokenExpired(pt, now)) {
      await tx.loyaltyToken.update({
        where: { id: pt.id },
        data: { status: "expirado" },
      });
    } else {
      return {
        ok: true,
        created: false,
        alreadyRedeemed: false,
        token: serializeLoyaltyToken({ ...pt, client }),
      };
    }
  }

  const createdToken = await tx.loyaltyToken.create({
    data: {
      token: generateLoyaltyTokenString(),
      clientId: client.id,
      clientPhone: client.phone,
      appointmentId: appt.id,
      serviceName: appt.serviceName,
      status: "pendente",
      expiresAt: computeTokenExpiresAt(now),
    },
  });

  return {
    ok: true,
    created: true,
    alreadyRedeemed: false,
    token: serializeLoyaltyToken({ ...createdToken, client }),
  };
}

export async function createStandaloneLoyaltyToken(
  tx: PrismaTx,
  input: { clientId: number; serviceName?: string },
  now: Date = new Date()
): Promise<
  | { ok: true; token: SerializedLoyaltyToken }
  | { ok: false; status: number; error: string }
> {
  const client = await tx.client.findUnique({
    where: { id: input.clientId },
  });
  if (!client) {
    return { ok: false, status: 404, error: "Cliente não encontrada." };
  }

  const created = await tx.loyaltyToken.create({
    data: {
      token: generateLoyaltyTokenString(),
      clientId: client.id,
      clientPhone: client.phone,
      appointmentId: null,
      serviceName: (input.serviceName || "Atendimento avulso").trim(),
      status: "pendente",
      expiresAt: computeTokenExpiresAt(now),
    },
  });

  return {
    ok: true,
    token: serializeLoyaltyToken({ ...created, client }),
  };
}

export async function ensureLoyaltyLinktreeItem(): Promise<void> {
  const [totalLinks, existingLoyaltyLink] = await Promise.all([
    prisma.linkItem.count(),
    prisma.linkItem.findFirst({
      where: { url: "/fidelidade" },
      select: { id: true },
    }),
  ]);

  if (totalLinks > 0 && !existingLoyaltyLink) {
    const maxOrder = await prisma.linkItem.aggregate({
      _max: { order: true },
    });
    await prisma.linkItem.create({
      data: {
        title: "🎁 Meu Cartão Fidelidade",
        subtitle: "Acompanhe seus carimbos e seu procedimento gratuito",
        url: "/fidelidade",
        icon: "sparkles",
        highlight: false,
        active: true,
        order: (maxOrder._max.order ?? 0) + 1,
      },
    });
  }
}
