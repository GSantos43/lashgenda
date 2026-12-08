import { NextRequest, NextResponse, connection } from "next/server";
import { prisma, ensureSeedData } from "@/lib/prisma";
import { parseSlots, parseWeeklySlots } from "@/lib/schedule";

const BOOKING_CONFIG_SELECT = {
  id: true,
  studioName: true,
  professionalName: true,
  whatsapp: true,
  logoUrl: true,
  minAdvanceHours: true,
  availableSlotsJson: true,
  weeklySlotsJson: true,
} as const;

const BOOKING_SERVICE_SELECT = {
  id: true,
  name: true,
  category: true,
  description: true,
  price: true,
  duration: true,
  imageUrl: true,
  featured: true,
} as const;

export async function GET(req: NextRequest) {
  await connection();
  try {
    const scope = req.nextUrl.searchParams.get("scope");

    if (scope === "booking") {
      let [config, services, fullDayBlocks] = await Promise.all([
        prisma.studioConfig.findUnique({
          where: { id: 1 },
          select: BOOKING_CONFIG_SELECT,
        }),
        prisma.service.findMany({
          where: { active: true },
          orderBy: [{ order: "asc" }, { id: "asc" }],
          select: BOOKING_SERVICE_SELECT,
        }),
        prisma.scheduleBlock.findMany({
          where: { type: "dia" },
          select: { date: true },
          orderBy: { date: "asc" },
        }),
      ]);

      if (!config) {
        await ensureSeedData();
        [config, services, fullDayBlocks] = await Promise.all([
          prisma.studioConfig.findUnique({
            where: { id: 1 },
            select: BOOKING_CONFIG_SELECT,
          }),
          prisma.service.findMany({
            where: { active: true },
            orderBy: [{ order: "asc" }, { id: "asc" }],
            select: BOOKING_SERVICE_SELECT,
          }),
          prisma.scheduleBlock.findMany({
            where: { type: "dia" },
            select: { date: true },
            orderBy: { date: "asc" },
          }),
        ]);
      }

      if (!config) {
        return NextResponse.json(
          { error: "Configuração não encontrada" },
          { status: 404 }
        );
      }

      const fullDayBlockedDates = Array.from(
        new Set(fullDayBlocks.map((b) => b.date))
      ).sort();

      return NextResponse.json(
        {
          config: {
            id: config.id,
            studioName: config.studioName,
            professionalName: config.professionalName.trim() || "Isabele",
            whatsapp: config.whatsapp,
            logoUrl: config.logoUrl,
            minAdvanceHours: config.minAdvanceHours,
            availableSlots: parseSlots(config.availableSlotsJson),
            weeklySlots: parseWeeklySlots(config.weeklySlotsJson),
          },
          services,
          fullDayBlockedDates,
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    let [config, links, services, blocks] = await Promise.all([
      prisma.studioConfig.findUnique({ where: { id: 1 } }),
      prisma.linkItem.findMany({
        where: { active: true },
        orderBy: { order: "asc" },
      }),
      prisma.service.findMany({
        where: { active: true },
        orderBy: [{ order: "asc" }, { id: "asc" }],
      }),
      prisma.scheduleBlock.findMany({
        orderBy: { date: "asc" },
      }),
    ]);

    if (!config) {
      await ensureSeedData();
      [config, links, services, blocks] = await Promise.all([
        prisma.studioConfig.findUnique({ where: { id: 1 } }),
        prisma.linkItem.findMany({
          where: { active: true },
          orderBy: { order: "asc" },
        }),
        prisma.service.findMany({
          where: { active: true },
          orderBy: [{ order: "asc" }, { id: "asc" }],
        }),
        prisma.scheduleBlock.findMany({
          orderBy: { date: "asc" },
        }),
      ]);
    }

    if (!config) {
      return NextResponse.json(
        { error: "Configuração não encontrada" },
        { status: 404 }
      );
    }

    const safeConfig = {
      id: config.id,
      studioName: config.studioName,
      professionalName: config.professionalName.trim() || "Isabele",
      tagline: config.tagline,
      bio: config.bio,
      address: config.address,
      whatsapp: config.whatsapp,
      instagram: config.instagram,
      logoUrl: config.logoUrl,
      coverUrl: config.coverUrl,
      badges: JSON.parse(config.badgesJson || "[]"),
      themeMode: config.themeMode,
      minAdvanceHours: config.minAdvanceHours,
      availableSlots: parseSlots(config.availableSlotsJson),
      weeklySlots: parseWeeklySlots(config.weeklySlotsJson),
      portfolio: JSON.parse(config.portfolioJson || "[]"),
      whatsappMessageTemplate:
        config.whatsappMessageTemplate ===
        "Olá Camila! Vim pelo seu link da bio e gostaria de tirar uma dúvida sobre os procedimentos de cílios ✨"
          ? "Olá! Vim pelo seu link da bio e gostaria de tirar uma dúvida sobre os procedimentos de cílios ✨"
          : config.whatsappMessageTemplate,
    };

    const fullDayBlockedDates = Array.from(
      new Set(blocks.filter((b) => b.type === "dia").map((b) => b.date))
    ).sort();

    return NextResponse.json({
      config: safeConfig,
      links,
      services,
      blocks,
      fullDayBlockedDates,
    });
  } catch (error: unknown) {
    console.error("Error in GET /api/public:", error);
    return NextResponse.json(
      { error: "Erro ao carregar dados do estúdio" },
      { status: 500 }
    );
  }
}
