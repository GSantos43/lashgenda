import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureClientFromAppointmentsByPhone } from "@/lib/loyalty-server";
import {
  LOYALTY_STAMPS_PER_REWARD,
  executeRedeemLoyaltyToken,
  getCardVisualProgress,
  getClientFirstName,
  isValidBrazilianPhone,
  maskClientPhone,
  normalizeClientPhone,
  resolveEffectiveTokenStatus,
} from "@/lib/loyalty";

async function loadPublicStudioInfo() {
  const config = await prisma.studioConfig.findUnique({
    where: { id: 1 },
    select: {
      studioName: true,
      logoUrl: true,
      whatsapp: true,
      instagram: true,
    },
  });
  return {
    studioName: config?.studioName || "Isabele Lash",
    logoUrl: config?.logoUrl || "/isa.png",
    whatsapp: config?.whatsapp || "5577988350460",
    instagram: config?.instagram || "",
  };
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const tokenParam = (searchParams.get("token") || "").trim();
    const phoneParam = (searchParams.get("phone") || "").trim();

    if (tokenParam) {
      const [record, studio] = await Promise.all([
        prisma.loyaltyToken.findUnique({
          where: { token: tokenParam },
          include: {
            client: {
              include: {
                loyaltyEvents: {
                  orderBy: { createdAt: "desc" },
                  take: 12,
                },
              },
            },
          },
        }),
        loadPublicStudioInfo(),
      ]);

      if (!record) {
        return NextResponse.json(
          {
            found: false,
            error: "QR Code não encontrado ou inválido.",
            studio,
          },
          { status: 404, headers: { "Cache-Control": "no-store" } }
        );
      }

      const effectiveStatus = resolveEffectiveTokenStatus(record);
      const client = record.client;
      const visual = getCardVisualProgress(client);

      return NextResponse.json(
        {
          found: true,
          studio,
          tokenInfo: {
            id: record.id,
            token: record.token,
            status: effectiveStatus,
            serviceName: record.serviceName,
            expiresAt: record.expiresAt.toISOString(),
            redeemedAt: record.redeemedAt
              ? record.redeemedAt.toISOString()
              : null,
            createdAt: record.createdAt.toISOString(),
            clientFirstName: getClientFirstName(client.name),
            maskedPhone: maskClientPhone(client.phone),
          },
          card: {
            clientName: getClientFirstName(client.name),
            maskedPhone: maskClientPhone(client.phone),
            loyaltyStampsTotal: client.loyaltyStampsTotal,
            loyaltyCurrentStamps: client.loyaltyCurrentStamps,
            freeMaintenancesAvailable: client.freeMaintenancesAvailable,
            freeMaintenancesRedeemed: client.freeMaintenancesRedeemed,
            stampsPerReward: LOYALTY_STAMPS_PER_REWARD,
            ...visual,
            events: client.loyaltyEvents.map((e) => ({
              id: e.id,
              type: e.type,
              deltaStamps: e.deltaStamps,
              deltaRewards: e.deltaRewards,
              serviceName: e.serviceName,
              note: e.note,
              createdAt: e.createdAt.toISOString(),
            })),
          },
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    if (phoneParam) {
      const normalized = normalizeClientPhone(phoneParam);
      if (!isValidBrazilianPhone(normalized)) {
        return NextResponse.json(
          {
            error:
              "Informe um número de WhatsApp válido com DDD (10 ou 11 dígitos).",
          },
          { status: 400 }
        );
      }

      await ensureClientFromAppointmentsByPhone(normalized).catch(() => null);

      const [client, studio] = await Promise.all([
        prisma.client.findUnique({
          where: { phone: normalized },
          include: {
            loyaltyEvents: {
              where: { deltaStamps: { gt: 0 } },
              orderBy: { createdAt: "desc" },
              take: 20,
            },
          },
        }),
        loadPublicStudioInfo(),
      ]);

      if (!client) {
        return NextResponse.json(
          {
            found: false,
            studio,
            card: null,
          },
          { headers: { "Cache-Control": "no-store" } }
        );
      }

      const visual = getCardVisualProgress(client);
      return NextResponse.json(
        {
          found: true,
          studio,
          card: {
            clientName: client.name,
            firstName: getClientFirstName(client.name),
            phone: client.phone,
            maskedPhone: maskClientPhone(client.phone),
            loyaltyStampsTotal: client.loyaltyStampsTotal,
            loyaltyCurrentStamps: client.loyaltyCurrentStamps,
            freeMaintenancesAvailable: client.freeMaintenancesAvailable,
            freeMaintenancesRedeemed: client.freeMaintenancesRedeemed,
            stampsPerReward: LOYALTY_STAMPS_PER_REWARD,
            ...visual,
            events: client.loyaltyEvents.map((e) => ({
              id: e.id,
              type: e.type,
              deltaStamps: e.deltaStamps,
              deltaRewards: e.deltaRewards,
              serviceName: e.serviceName,
              note: e.note,
              createdAt: e.createdAt.toISOString(),
            })),
          },
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    const studio = await loadPublicStudioInfo();
    return NextResponse.json(
      { studio },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("Error in GET /api/loyalty:", error);
    return NextResponse.json(
      { error: "Erro ao consultar cartão fidelidade." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const token = typeof body?.token === "string" ? body.token.trim() : "";

    if (!token) {
      return NextResponse.json(
        { error: "QR Code inválido." },
        { status: 400 }
      );
    }

    const result = await prisma.$transaction(async (tx) => {
      return executeRedeemLoyaltyToken(
        {
          findTokenByString: (t) =>
            tx.loyaltyToken.findUnique({
              where: { token: t },
              include: { client: true },
            }),
          markTokenExpired: (id) =>
            tx.loyaltyToken.update({
              where: { id },
              data: { status: "expirado" },
            }),
          claimPendingToken: async (id, redeemedAt) => {
            const updated = await tx.loyaltyToken.updateMany({
              where: { id, status: "pendente" },
              data: { status: "resgatado", redeemedAt },
            });
            return updated.count === 1;
          },
          updateClientCounters: (clientId, counters) =>
            tx.client.update({
              where: { id: clientId },
              data: counters,
            }),
          createLoyaltyEvent: (data) =>
            tx.loyaltyEvent.create({ data }),
        },
        { token }
      );
    });

    if (!result.ok) {
      const card = result.client
        ? {
            clientName: getClientFirstName(result.client.name),
            phone: result.client.phone,
            maskedPhone: maskClientPhone(result.client.phone),
            loyaltyStampsTotal: result.client.loyaltyStampsTotal,
            loyaltyCurrentStamps: result.client.loyaltyCurrentStamps,
            freeMaintenancesAvailable: result.client.freeMaintenancesAvailable,
            freeMaintenancesRedeemed: result.client.freeMaintenancesRedeemed,
            stampsPerReward: LOYALTY_STAMPS_PER_REWARD,
            ...getCardVisualProgress(result.client),
          }
        : null;

      return NextResponse.json(
        {
          error: result.error,
          code: result.code,
          card,
        },
        { status: result.status }
      );
    }

    const recentEvents = await prisma.loyaltyEvent.findMany({
      where: { clientId: result.client.id },
      orderBy: { createdAt: "desc" },
      take: 15,
    });

    const visual = getCardVisualProgress(result.client);

    return NextResponse.json({
      success: true,
      rewardsEarned: result.rewardsEarned,
      serviceName: result.serviceName,
      card: {
        clientName: result.client.name,
        firstName: getClientFirstName(result.client.name),
        phone: result.client.phone,
        maskedPhone: maskClientPhone(result.client.phone),
        loyaltyStampsTotal: result.client.loyaltyStampsTotal,
        loyaltyCurrentStamps: result.client.loyaltyCurrentStamps,
        freeMaintenancesAvailable: result.client.freeMaintenancesAvailable,
        freeMaintenancesRedeemed: result.client.freeMaintenancesRedeemed,
        stampsPerReward: LOYALTY_STAMPS_PER_REWARD,
        ...visual,
        events: recentEvents.map((e) => ({
          id: e.id,
          type: e.type,
          deltaStamps: e.deltaStamps,
          deltaRewards: e.deltaRewards,
          serviceName: e.serviceName,
          note: e.note,
          createdAt: e.createdAt.toISOString(),
        })),
      },
    });
  } catch (error) {
    console.error("Error in POST /api/loyalty:", error);
    return NextResponse.json(
      { error: "Erro ao registrar carimbo no cartão fidelidade." },
      { status: 500 }
    );
  }
}
