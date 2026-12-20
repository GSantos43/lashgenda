import { NextRequest, NextResponse, connection } from "next/server";
import { prisma, ensureSeedData } from "@/lib/prisma";
import { parseSlots, parseWeeklySlots } from "@/lib/schedule";
import { resolveRemovalAddon } from "@/lib/removal-addon";
import { ensureLoyaltyLinktreeItem } from "@/lib/loyalty-server";

let loyaltyLinkChecked = false;

const HOME_CONFIG_SELECT = {
  id: true,
  studioName: true,
  professionalName: true,
  tagline: true,
  bio: true,
  address: true,
  whatsapp: true,
  instagram: true,
  logoUrl: true,
  whatsappMessageTemplate: true,
} as const;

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

interface PublicServiceRow {
  id: number;
  name: string;
  category: string;
  description: string;
  price: number;
  duration: string;
  imageUrl: string;
  featured: boolean;
  active: boolean;
  order: number;
}

const LEGACY_WHATSAPP_TEMPLATE =
  "Olá Camila! Vim pelo seu link da bio e gostaria de tirar uma dúvida sobre os procedimentos de cílios ✨";
const DEFAULT_WHATSAPP_TEMPLATE =
  "Olá! Vim pelo seu link da bio e gostaria de tirar uma dúvida sobre os procedimentos de cílios ✨";

/**
 * Fetches services while replacing inline `data:` base64 strings directly inside
 * PostgreSQL with lightweight, content-hashed `/api/services/:id/image?v=:hash`
 * URLs. This avoids transferring megabytes of base64 over the DB and HTTP wires.
 */
async function fetchPublicServicesLight(): Promise<PublicServiceRow[]> {
  const rows = await prisma.$queryRaw<PublicServiceRow[]>`
    SELECT
      "id",
      "name",
      "category",
      "description",
      "price",
      "duration",
      "featured",
      "active",
      "order",
      CASE
        WHEN "imageUrl" LIKE 'data:%'
          THEN '/api/services/' || "id"::text || '/image?v=' || substr(md5("imageUrl"), 1, 10)
        ELSE "imageUrl"
      END AS "imageUrl"
    FROM "Service"
    ORDER BY "order" ASC, "id" ASC
  `;

  return rows.map((row) => ({
    id: Number(row.id),
    name: row.name,
    category: row.category,
    description: row.description,
    price: Number(row.price),
    duration: row.duration,
    imageUrl: typeof row.imageUrl === "string" ? row.imageUrl : "",
    featured: Boolean(row.featured),
    active: Boolean(row.active),
    order: Number(row.order),
  }));
}

export async function GET(req: NextRequest) {
  await connection();
  try {
    const scope = req.nextUrl.searchParams.get("scope");

    if (scope === "home") {
      if (!loyaltyLinkChecked) {
        loyaltyLinkChecked = true;
        await ensureLoyaltyLinktreeItem().catch(() => {
          loyaltyLinkChecked = false;
        });
      }
      let [config, links] = await Promise.all([
        prisma.studioConfig.findUnique({
          where: { id: 1 },
          select: HOME_CONFIG_SELECT,
        }),
        prisma.linkItem.findMany({
          where: { active: true },
          orderBy: { order: "asc" },
        }),
      ]);

      if (!config) {
        await ensureSeedData();
        [config, links] = await Promise.all([
          prisma.studioConfig.findUnique({
            where: { id: 1 },
            select: HOME_CONFIG_SELECT,
          }),
          prisma.linkItem.findMany({
            where: { active: true },
            orderBy: { order: "asc" },
          }),
        ]);
      }

      if (!config) {
        return NextResponse.json(
          { error: "Configuração não encontrada" },
          { status: 404 }
        );
      }

      return NextResponse.json(
        {
          config: {
            id: config.id,
            studioName: config.studioName,
            professionalName: config.professionalName.trim() || "Isabele",
            tagline: config.tagline,
            bio: config.bio,
            address: config.address,
            whatsapp: config.whatsapp,
            instagram: config.instagram,
            logoUrl: config.logoUrl,
            whatsappMessageTemplate:
              config.whatsappMessageTemplate === LEGACY_WHATSAPP_TEMPLATE
                ? DEFAULT_WHATSAPP_TEMPLATE
                : config.whatsappMessageTemplate,
          },
          links,
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    if (scope === "booking") {
      let [config, allServices, fullDayBlocks] = await Promise.all([
        prisma.studioConfig.findUnique({
          where: { id: 1 },
          select: BOOKING_CONFIG_SELECT,
        }),
        fetchPublicServicesLight(),
        prisma.scheduleBlock.findMany({
          where: { type: "dia" },
          select: { date: true },
          orderBy: { date: "asc" },
        }),
      ]);

      if (!config) {
        await ensureSeedData();
        [config, allServices, fullDayBlocks] = await Promise.all([
          prisma.studioConfig.findUnique({
            where: { id: 1 },
            select: BOOKING_CONFIG_SELECT,
          }),
          fetchPublicServicesLight(),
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

      const services = allServices.filter((s) => s.active);
      const removalAddon = resolveRemovalAddon(allServices);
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
          removalAddon,
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    let [config, links, allServices, blocks] = await Promise.all([
      prisma.studioConfig.findUnique({ where: { id: 1 } }),
      prisma.linkItem.findMany({
        where: { active: true },
        orderBy: { order: "asc" },
      }),
      fetchPublicServicesLight(),
      prisma.scheduleBlock.findMany({
        orderBy: { date: "asc" },
      }),
    ]);

    if (!config) {
      await ensureSeedData();
      [config, links, allServices, blocks] = await Promise.all([
        prisma.studioConfig.findUnique({ where: { id: 1 } }),
        prisma.linkItem.findMany({
          where: { active: true },
          orderBy: { order: "asc" },
        }),
        fetchPublicServicesLight(),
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

    const services = allServices.filter((s) => s.active);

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
        config.whatsappMessageTemplate === LEGACY_WHATSAPP_TEMPLATE
          ? DEFAULT_WHATSAPP_TEMPLATE
          : config.whatsappMessageTemplate,
    };

    const fullDayBlockedDates = Array.from(
      new Set(blocks.filter((b) => b.type === "dia").map((b) => b.date))
    ).sort();

    const removalAddon = resolveRemovalAddon(allServices);

    return NextResponse.json({
      config: safeConfig,
      links,
      services,
      blocks,
      fullDayBlockedDates,
      removalAddon,
    });
  } catch (error: unknown) {
    console.error("Error in GET /api/public:", error);
    return NextResponse.json(
      { error: "Erro ao carregar dados do estúdio" },
      { status: 500 }
    );
  }
}
