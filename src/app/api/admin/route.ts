import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import nodemailer from "nodemailer";
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from "@simplewebauthn/server";
import { prisma, ensureSeedData, normalizePhone } from "@/lib/prisma";
import {
  normalizeSlots,
  normalizeWeeklySlots,
  parseSlots,
  parseWeeklySlots,
} from "@/lib/schedule";
import {
  ACTIVE_APPOINTMENT_STATUSES,
  REACTIVATE_SLOT_CONFLICT_MESSAGE,
  SLOT_ALREADY_BOOKED_MESSAGE,
  acquireAppointmentSlotLock,
  executeAdminAppointmentUpdate,
  executeAppointmentStatusUpdate,
  executeManualAppointmentCreate,
  isUniqueSlotConstraintError,
} from "@/lib/appointment-slot";
import {
  parseScheduleBlockId,
  validateScheduleBlockInput,
} from "@/lib/schedule-block";
import {
  acquireWeeklySlotsLock,
  executeWeeklySlotsMutation,
} from "@/lib/weekly-slots-transaction";
import { resolveRemovalAddon } from "@/lib/removal-addon";
import {
  buildServiceOrderUpdates,
  parseServiceOrderIds,
} from "@/lib/service-order";
import {
  executeAdjustClientStamps,
  executeRedeemFreeMaintenance,
  isValidBrazilianPhone,
  normalizeClientPhone,
  resolveEffectiveTokenStatus,
} from "@/lib/loyalty";
import {
  createStandaloneLoyaltyToken,
  ensureLoyaltyLinktreeItem,
  ensureOrCreateAppointmentLoyaltyToken,
  resolveQrRedeemOrigin,
  serializeLoyaltyToken,
  syncClientsFromAppointments,
  upsertClientByPhone,
} from "@/lib/loyalty-server";

export interface StoredPasskey {
  id: string;
  publicKey: string; // base64url
  counter: number;
  deviceType?: "singleDevice" | "multiDevice";
  backedUp?: boolean;
  transports?: string[];
  name: string;
  createdAt: string;
}

interface LoginAttemptRecord {
  count: number;
  firstAttemptAt: number;
  lockedUntil: number;
}

const MAX_LOGIN_ATTEMPTS = 5;
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes
const CHALLENGE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const RECOVERY_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_SERVICE_IMAGE_BYTES = 10 * 1024 * 1024;

function getBase64ByteLength(base64: string): number {
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  return Math.floor((base64.length * 3) / 4) - padding;
}

function validateServiceImageUrl(value: unknown): {
  imageUrl?: string;
  error?: string;
} {
  if (value === undefined || value === null || value === "") {
    return { imageUrl: "" };
  }

  if (typeof value !== "string") {
    return { error: "A foto do procedimento é inválida." };
  }

  const imageUrl = value.trim();
  const dataUrlMatch = /^data:image\/(?:avif|gif|jpe?g|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(
    imageUrl
  );

  if (dataUrlMatch) {
    if (getBase64ByteLength(dataUrlMatch[1]) > MAX_SERVICE_IMAGE_BYTES) {
      return { error: "A foto do procedimento deve ter no máximo 10 MB." };
    }
    return { imageUrl };
  }

  if (imageUrl.startsWith("/") || /^https?:\/\//i.test(imageUrl)) {
    return { imageUrl };
  }

  return { error: "A foto do procedimento deve ser uma imagem válida." };
}

const globalForRateLimit = globalThis as unknown as {
  __adminLoginAttempts?: Map<string, LoginAttemptRecord>;
  __webauthnChallenges?: Map<
    string,
    { challenge: string; expiresAt: number; role?: "admin" | "superadmin" }
  >;
  __passwordRecoveryCodes?: Map<
    string,
    {
      code: string;
      expiresAt: number;
      attempts: number;
      role: "admin" | "superadmin";
    }
  >;
};

const loginAttemptsMap =
  globalForRateLimit.__adminLoginAttempts ??
  (globalForRateLimit.__adminLoginAttempts = new Map<
    string,
    LoginAttemptRecord
  >());

const webauthnChallengesMap =
  globalForRateLimit.__webauthnChallenges ??
  (globalForRateLimit.__webauthnChallenges = new Map<
    string,
    { challenge: string; expiresAt: number; role?: "admin" | "superadmin" }
  >());

const passwordRecoveryMap =
  globalForRateLimit.__passwordRecoveryCodes ??
  (globalForRateLimit.__passwordRecoveryCodes = new Map<
    string,
    {
      code: string;
      expiresAt: number;
      attempts: number;
      role: "admin" | "superadmin";
    }
  >());

function maskEmail(email: string): string {
  const clean = (email || "").trim();
  const [userPart, domainPart] = clean.split("@");
  if (!userPart || !domainPart) return "";
  const visible =
    userPart.length <= 2
      ? userPart[0] || "*"
      : `${userPart.slice(0, 2)}${"*".repeat(Math.min(5, userPart.length - 2))}`;
  return `${visible}@${domainPart}`;
}

async function sendRecoveryEmail(params: {
  to: string;
  studioName: string;
  subject: string;
  html: string;
  text: string;
  config: {
    smtpHost?: string | null;
    smtpPort?: number | null;
    smtpUser?: string | null;
    smtpPass?: string | null;
  };
}) {
  const host = (
    params.config.smtpHost ||
    process.env.SMTP_HOST ||
    "smtp.gmail.com"
  ).trim();
  const port = Number(params.config.smtpPort || process.env.SMTP_PORT || 465);
  const rawUser = (
    params.config.smtpUser ||
    process.env.SMTP_USER ||
    ""
  ).trim();
  const user = rawUser.includes("@") ? rawUser : params.to.trim();
  const pass = (
    params.config.smtpPass ||
    process.env.SMTP_PASS ||
    ""
  ).replace(/\s+/g, "");

  if (!user || !pass) {
    throw new Error(
      "Credenciais SMTP não configuradas. Configure o e-mail e Senha de App nas configurações do painel (ou no arquivo .env)."
    );
  }

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });

  await transporter.sendMail({
    from: `"${params.studioName || "Painel Executivo"}" <${user}>`,
    to: params.to,
    subject: params.subject,
    text: params.text,
    html: params.html,
  });
}

function parsePasskeys(rawJson?: string | null): StoredPasskey[] {
  if (!rawJson) return [];
  try {
    const parsed = JSON.parse(rawJson);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function getRpIdAndOrigin(req: NextRequest): { rpID: string; origin: string } {
  const originHeader = req.headers.get("origin");
  const hostHeader =
    req.headers.get("x-forwarded-host") ||
    req.headers.get("host") ||
    "localhost:3000";
  const protoHeader =
    req.headers.get("x-forwarded-proto") ||
    (hostHeader.startsWith("localhost") || hostHeader.startsWith("127.0.0.1")
      ? "http"
      : "https");

  const origin = originHeader || `${protoHeader}://${hostHeader}`;
  let rpID = hostHeader.split(":")[0];
  try {
    rpID = new URL(origin).hostname;
  } catch {
    // fallback to hostHeader without port
  }
  return { rpID, origin };
}

function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0].trim();
  }
  return req.headers.get("x-real-ip")?.trim() || "local-client";
}

function safeCompare(a: string, b: string): boolean {
  const hashA = crypto.createHash("sha256").update(a).digest();
  const hashB = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}


interface FullStudioConfigRow {
  id: number;
  studioName: string;
  professionalName: string;
  tagline: string;
  bio: string;
  address: string;
  whatsapp: string;
  instagram: string;
  logoUrl: string;
  coverUrl: string;
  badgesJson: string;
  themeMode: string;
  minAdvanceHours: number;
  availableSlotsJson: string;
  weeklySlotsJson: string;
  portfolioJson: string;
  whatsappMessageTemplate: string;
  adminUsername: string;
  adminPassword: string;
  adminEmail?: string;
  superAdminUsername?: string;
  superAdminPassword?: string;
  superAdminEmail?: string;
  superAdminPasskeysJson?: string;
  superAdminRequire2FA?: number | boolean;
  smtpHost?: string;
  smtpPort?: number;
  smtpUser?: string;
  smtpPass?: string;
  passkeysJson?: string;
  requirePasskey2FA?: number | boolean;
}

async function getStudioConfigRow(): Promise<FullStudioConfigRow | null> {
  const rows = await prisma.$queryRawUnsafe<FullStudioConfigRow[]>(
    `SELECT * FROM "StudioConfig" WHERE "id" = 1 LIMIT 1`
  );
  if (!rows || rows.length === 0) return null;
  const row = rows[0];
  return {
    ...row,
    superAdminUsername: row.superAdminUsername || "fr4nce",
    superAdminPassword: row.superAdminPassword || "yeshua77377",
    superAdminEmail: row.superAdminEmail || "guilhermefrance9@gmail.com",
    requirePasskey2FA: Boolean(row.requirePasskey2FA),
    superAdminRequire2FA: Boolean(row.superAdminRequire2FA),
  };
}

function buildSessionToken(
  role: "admin" | "superadmin",
  user: string,
  pass: string
): string {
  return Buffer.from(`${role}:${user}:${pass}`).toString("base64");
}

async function getAuthRole(
  req: NextRequest,
  skipSeed = false
): Promise<"admin" | "superadmin" | null> {
  const token = req.cookies.get("lash_admin_session")?.value;
  if (!skipSeed) {
    await ensureSeedData();
  }
  if (!token) return null;
  const config = await getStudioConfigRow();
  if (!config) return null;

  const expectedAdmin = buildSessionToken(
    "admin",
    config.adminUsername,
    config.adminPassword
  );
  const legacyAdmin = Buffer.from(
    `${config.adminUsername}:${config.adminPassword}`
  ).toString("base64");

  if (safeCompare(token, expectedAdmin) || safeCompare(token, legacyAdmin)) {
    return "admin";
  }

  const superUser = config.superAdminUsername || "fr4nce";
  const superPass = config.superAdminPassword || "yeshua77377";
  const expectedSuper = buildSessionToken("superadmin", superUser, superPass);

  if (safeCompare(token, expectedSuper)) {
    return "superadmin";
  }

  return null;
}

export async function GET(req: NextRequest) {
  try {
    const role = await getAuthRole(req);
    const config = await getStudioConfigRow();
    const adminPasskeys = parsePasskeys(config?.passkeysJson);
    const superPasskeys = parsePasskeys(config?.superAdminPasskeysJson);
    const allPasskeysCount = adminPasskeys.length + superPasskeys.length;

    if (!role) {
      const smtpConfigured = Boolean(
        (config?.smtpUser || process.env.SMTP_USER) &&
          (config?.smtpPass || process.env.SMTP_PASS)
      );

      return NextResponse.json(
        {
          authenticated: false,
          hasPasskeys: allPasskeysCount > 0,
          hasRecoveryEmail: smtpConfigured,
        },
        { status: 401 }
      );
    }

    const activePasskeys =
      role === "superadmin" ? superPasskeys : adminPasskeys;
    const activeRequire2FA =
      role === "superadmin"
        ? Boolean(config?.superAdminRequire2FA)
        : Boolean(config?.requirePasskey2FA);

    await Promise.all([
      syncClientsFromAppointments().catch((err) =>
        console.error("Falha ao sincronizar clientes antigos:", err)
      ),
      ensureLoyaltyLinktreeItem().catch((err) =>
        console.error("Falha ao garantir botão fidelidade no Linktree:", err)
      ),
    ]);

    const [
      links,
      services,
      rawAppointments,
      blocks,
      blockedClients,
      whatsappEvents,
      rawClients,
    ] = await Promise.all([
      prisma.linkItem.findMany({
        orderBy: [{ order: "asc" }, { id: "asc" }],
      }),
      prisma.service.findMany({
        orderBy: [{ order: "asc" }, { id: "asc" }],
      }),
      prisma.appointment.findMany({
        orderBy: [{ date: "desc" }, { time: "asc" }],
        include: {
          loyaltyTokens: {
            orderBy: { createdAt: "desc" },
            take: 5,
          },
        },
      }),
      prisma.scheduleBlock.findMany({
        orderBy: [{ date: "asc" }, { startTime: "asc" }],
      }),
      prisma.blockedClient.findMany({
        orderBy: { createdAt: "desc" },
      }),
      prisma.whatsappEvent.findMany({
        orderBy: { createdAt: "desc" },
        take: 60,
      }),
      prisma.client.findMany({
        orderBy: { name: "asc" },
        include: {
          loyaltyEvents: {
            orderBy: { createdAt: "desc" },
            take: 25,
          },
          loyaltyTokens: {
            orderBy: { createdAt: "desc" },
            take: 10,
          },
        },
      }),
    ]);

    const qrRedeemOrigin = resolveQrRedeemOrigin(req.url);

    const appointments = rawAppointments.map(({ loyaltyTokens, ...appt }) => {
      const redeemedToken = loyaltyTokens.find((t) => t.status === "resgatado");
      const activePendingToken = loyaltyTokens.find(
        (t) => resolveEffectiveTokenStatus(t) === "pendente"
      );
      const chosenToken = redeemedToken || activePendingToken || loyaltyTokens[0] || null;
      return {
        ...appt,
        loyaltyToken: chosenToken
          ? serializeLoyaltyToken(
              {
                ...chosenToken,
                client: { name: appt.clientName },
              },
              qrRedeemOrigin
            )
          : null,
      };
    });

    const statsByClientId = new Map<
      number,
      { total: number; completed: number; lastDate: string | null }
    >();
    const statsByPhone = new Map<
      string,
      { total: number; completed: number; lastDate: string | null }
    >();

    for (const appt of appointments) {
      const updateBucket = (
        map: Map<number, { total: number; completed: number; lastDate: string | null }> | Map<string, { total: number; completed: number; lastDate: string | null }>,
        key: number | string
      ) => {
        const cur = (map as Map<number | string, { total: number; completed: number; lastDate: string | null }>).get(key) || {
          total: 0,
          completed: 0,
          lastDate: null,
        };
        if (appt.status !== "cancelado") {
          cur.total += 1;
        }
        if (appt.status === "concluido") {
          cur.completed += 1;
        }
        if (!cur.lastDate || appt.date > cur.lastDate) {
          cur.lastDate = appt.date;
        }
        (map as Map<number | string, { total: number; completed: number; lastDate: string | null }>).set(key, cur);
      };

      if (appt.clientId) {
        updateBucket(statsByClientId, appt.clientId);
      } else if (appt.clientPhone) {
        const norm = normalizeClientPhone(appt.clientPhone);
        if (norm) updateBucket(statsByPhone, norm);
      }
    }

    const clients = rawClients.map((c) => {
      const byId = statsByClientId.get(c.id);
      const byPhone = statsByPhone.get(c.phone);
      const total = (byId?.total || 0) + (byPhone?.total || 0);
      const completed = (byId?.completed || 0) + (byPhone?.completed || 0);
      const lastDate =
        byId?.lastDate && byPhone?.lastDate
          ? byId.lastDate > byPhone.lastDate
            ? byId.lastDate
            : byPhone.lastDate
          : byId?.lastDate || byPhone?.lastDate || null;

      return {
        id: c.id,
        phone: c.phone,
        name: c.name,
        address: c.address,
        notes: c.notes,
        loyaltyStampsTotal: c.loyaltyStampsTotal,
        loyaltyCurrentStamps: c.loyaltyCurrentStamps,
        freeMaintenancesAvailable: c.freeMaintenancesAvailable,
        freeMaintenancesRedeemed: c.freeMaintenancesRedeemed,
        appointmentsCount: total,
        completedAppointmentsCount: completed,
        lastAppointmentDate: lastDate,
        createdAt: c.createdAt.toISOString(),
        updatedAt: c.updatedAt.toISOString(),
        loyaltyEvents: c.loyaltyEvents.map((e) => ({
          id: e.id,
          type: e.type,
          deltaStamps: e.deltaStamps,
          deltaRewards: e.deltaRewards,
          appointmentId: e.appointmentId,
          tokenId: e.tokenId,
          serviceName: e.serviceName,
          note: e.note,
          createdAt: e.createdAt.toISOString(),
        })),
        loyaltyTokens: c.loyaltyTokens.map((t) =>
          serializeLoyaltyToken(
            { ...t, client: { name: c.name } },
            qrRedeemOrigin
          )
        ),
      };
    });

    const hasRecoveryEmail = Boolean(
      (config?.smtpUser || process.env.SMTP_USER) &&
        (config?.smtpPass || process.env.SMTP_PASS)
    );

    const safeConfigForRole = config
      ? (() => {
          const baseConfig = {
            id: config.id,
            studioName: config.studioName,
            professionalName: config.professionalName,
            tagline: config.tagline,
            bio: config.bio,
            address: config.address,
            whatsapp: config.whatsapp,
            instagram: config.instagram,
            logoUrl: config.logoUrl,
            coverUrl: config.coverUrl,
            badgesJson: config.badgesJson,
            themeMode: config.themeMode,
            minAdvanceHours: config.minAdvanceHours,
            availableSlotsJson: config.availableSlotsJson,
            weeklySlotsJson: config.weeklySlotsJson,
            portfolioJson: config.portfolioJson,
            whatsappMessageTemplate: config.whatsappMessageTemplate,
            adminUsername: config.adminUsername,
            adminPassword: config.adminPassword,
            adminEmail: config.adminEmail,
            badges: JSON.parse(config.badgesJson || "[]"),
            availableSlots: parseSlots(config.availableSlotsJson),
            weeklySlots: parseWeeklySlots(config.weeklySlotsJson),
            portfolio: JSON.parse(config.portfolioJson || "[]"),
            requirePasskey2FA: activeRequire2FA,
            adminRequirePasskey2FA: Boolean(config.requirePasskey2FA),
            passkeys: activePasskeys.map((pk) => ({
              id: pk.id,
              name: pk.name,
              createdAt: pk.createdAt,
              deviceType: pk.deviceType,
              backedUp: pk.backedUp,
            })),
            adminPasskeys: adminPasskeys.map((pk) => ({
              id: pk.id,
              name: pk.name,
              createdAt: pk.createdAt,
            })),
          };

          if (role !== "superadmin") {
            return baseConfig;
          }

          return {
            ...baseConfig,
            superAdminUsername: config.superAdminUsername,
            superAdminPassword: config.superAdminPassword,
            superAdminEmail: config.superAdminEmail,
            superAdminRequire2FA: Boolean(config.superAdminRequire2FA),
            smtpHost: config.smtpHost,
            smtpPort: config.smtpPort,
            smtpUser: config.smtpUser,
            smtpPass: config.smtpPass,
            superAdminPasskeys: superPasskeys.map((pk) => ({
              id: pk.id,
              name: pk.name,
              createdAt: pk.createdAt,
            })),
          };
        })()
      : null;

    return NextResponse.json(
      {
        authenticated: true,
        role,
        hasRecoveryEmail,
        config: safeConfigForRole,
        links,
        services,
        appointments,
        blocks,
        blockedClients,
        whatsappEvents,
        clients,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("Error in GET /api/admin:", error);
    return NextResponse.json({ error: "Erro ao carregar painel admin" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    await ensureSeedData();
    const body = await req.json();
    const { action } = body;

    if (action === "login") {
      const clientIp = getClientIp(req);
      const now = Date.now();
      const record = loginAttemptsMap.get(clientIp);

      if (record && record.lockedUntil > now) {
        const remainingMinutes = Math.ceil(
          (record.lockedUntil - now) / (60 * 1000)
        );
        return NextResponse.json(
          {
            error: `Muitas tentativas falhas. Tente novamente em ${remainingMinutes} min.`,
          },
          { status: 429 }
        );
      }

      const { username, password } = body;
      const config = await getStudioConfigRow();
      const inputUser = String(username || "").trim();
      const inputPass = String(password || "");

      let matchedRole: "admin" | "superadmin" | null = null;
      if (config) {
        const superUser = config.superAdminUsername || "fr4nce";
        const superPass = config.superAdminPassword || "yeshua77377";
        if (
          safeCompare(inputUser, superUser) &&
          safeCompare(inputPass, superPass)
        ) {
          matchedRole = "superadmin";
        } else if (
          safeCompare(inputUser, config.adminUsername) &&
          (safeCompare(inputPass, config.adminPassword) ||
            safeCompare(inputPass, `${config.adminPassword}.`) ||
            safeCompare(inputPass, config.adminPassword.replace(/\.$/, "")))
        ) {
          matchedRole = "admin";
        }
      }

      if (!config || !matchedRole) {
        const prev =
          record && now - record.firstAttemptAt < ATTEMPT_WINDOW_MS
            ? record
            : { count: 0, firstAttemptAt: now, lockedUntil: 0 };
        const nextCount = prev.count + 1;
        const lockedUntil =
          nextCount >= MAX_LOGIN_ATTEMPTS ? now + LOCKOUT_DURATION_MS : 0;

        loginAttemptsMap.set(clientIp, {
          count: nextCount,
          firstAttemptAt: prev.firstAttemptAt,
          lockedUntil,
        });

        if (lockedUntil > now) {
          return NextResponse.json(
            {
              error:
                "Limite de tentativas excedido. Acesso bloqueado temporariamente por 15 minutos.",
            },
            { status: 429 }
          );
        }

        const remaining = MAX_LOGIN_ATTEMPTS - nextCount;
        return NextResponse.json(
          {
            error:
              remaining <= 2
                ? `Usuário ou senha incorretos. (${remaining} tentativa${remaining === 1 ? "" : "s"} restante${remaining === 1 ? "" : "s"})`
                : "Usuário ou senha incorretos.",
          },
          { status: 401 }
        );
      }

      loginAttemptsMap.delete(clientIp);

      if (matchedRole === "superadmin") {
        const superPasskeys = parsePasskeys(config.superAdminPasskeysJson);
        if (config.superAdminRequire2FA && superPasskeys.length > 0) {
          return NextResponse.json({
            require2FA: true,
            role: "superadmin",
            message:
              "Confirme sua identidade de SuperAdmin com Passkey (FaceID / Biometria).",
          });
        }

        const superUser = config.superAdminUsername || "fr4nce";
        const superPass = config.superAdminPassword || "yeshua77377";
        const token = buildSessionToken("superadmin", superUser, superPass);
        const res = NextResponse.json({
          success: true,
          role: "superadmin",
          username: superUser,
          displayName: superUser,
          message: "Login de SuperAdmin realizado com sucesso!",
        });
        res.cookies.set("lash_admin_session", token, {
          httpOnly: true,
          path: "/",
          maxAge: 60 * 60 * 24 * 14, // 14 days
          sameSite: "lax",
        });
        return res;
      }

      const storedPasskeys = parsePasskeys(config.passkeysJson);
      if (config.requirePasskey2FA && storedPasskeys.length > 0) {
        return NextResponse.json({
          require2FA: true,
          role: "admin",
          message: "Confirme sua identidade com Passkey (FaceID / Biometria).",
        });
      }

      const token = buildSessionToken(
        "admin",
        config.adminUsername,
        config.adminPassword
      );
      const res = NextResponse.json({
        success: true,
        role: "admin",
        username: config.adminUsername,
        displayName: config.professionalName || config.adminUsername,
        message: "Login realizado com sucesso!",
      });
      res.cookies.set("lash_admin_session", token, {
        httpOnly: true,
        path: "/",
        maxAge: 60 * 60 * 24 * 14, // 14 days
        sameSite: "lax",
      });
      return res;
    }

    if (action === "passkey_login_options") {
      const config = await getStudioConfigRow();
      const adminPasskeys = parsePasskeys(config?.passkeysJson);
      const superPasskeys = parsePasskeys(config?.superAdminPasskeysJson);
      const targetRole = body.role as "admin" | "superadmin" | undefined;
      const combinedPasskeys =
        targetRole === "superadmin"
          ? superPasskeys
          : targetRole === "admin"
          ? adminPasskeys
          : [...superPasskeys, ...adminPasskeys];

      if (!config || combinedPasskeys.length === 0) {
        return NextResponse.json(
          {
            error:
              "Nenhuma Passkey cadastrada ainda. Entre com usuário e senha para cadastrar.",
          },
          { status: 400 }
        );
      }

      const { rpID } = getRpIdAndOrigin(req);
      const options = await generateAuthenticationOptions({
        rpID,
        allowCredentials: combinedPasskeys.map((pk) => ({
          id: pk.id,
          transports: pk.transports,
        })),
        userVerification: "preferred",
      });

      const clientIp = getClientIp(req);
      webauthnChallengesMap.set(`auth:${clientIp}`, {
        challenge: options.challenge,
        expiresAt: Date.now() + CHALLENGE_TTL_MS,
      });

      return NextResponse.json({ options });
    }

    if (action === "passkey_login_verify") {
      const clientIp = getClientIp(req);
      const challengeEntry = webauthnChallengesMap.get(`auth:${clientIp}`);
      if (!challengeEntry || challengeEntry.expiresAt < Date.now()) {
        return NextResponse.json(
          { error: "Desafio expirado. Tente novamente." },
          { status: 400 }
        );
      }

      const config = await getStudioConfigRow();
      if (!config) {
        return NextResponse.json(
          { error: "Configuração não encontrada." },
          { status: 404 }
        );
      }

      const adminPasskeys = parsePasskeys(config.passkeysJson);
      const superPasskeys = parsePasskeys(config.superAdminPasskeysJson);
      const credentialResponse = body.credential;

      const matchedSuper = superPasskeys.find(
        (pk) => pk.id === credentialResponse?.id
      );
      const matchedAdmin = adminPasskeys.find(
        (pk) => pk.id === credentialResponse?.id
      );
      const matched = matchedSuper || matchedAdmin;
      const matchedRole: "superadmin" | "admin" = matchedSuper
        ? "superadmin"
        : "admin";

      if (!matched) {
        return NextResponse.json(
          { error: "Passkey não reconhecida neste painel." },
          { status: 401 }
        );
      }

      const { rpID, origin } = getRpIdAndOrigin(req);
      const verification = await verifyAuthenticationResponse({
        response: credentialResponse,
        expectedChallenge: challengeEntry.challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        credential: {
          id: matched.id,
          publicKey: new Uint8Array(
            Buffer.from(matched.publicKey, "base64url")
          ),
          counter: matched.counter,
          transports: matched.transports,
        },
        requireUserVerification: false,
      });

      if (!verification.verified) {
        return NextResponse.json(
          { error: "Falha ao verificar biometria / Passkey." },
          { status: 401 }
        );
      }

      webauthnChallengesMap.delete(`auth:${clientIp}`);
      loginAttemptsMap.delete(clientIp);

      if (matchedRole === "superadmin") {
        const updatedSuper = superPasskeys.map((pk) =>
          pk.id === matched.id
            ? {
                ...pk,
                counter:
                  verification.authenticationInfo.newCounter ?? pk.counter,
              }
            : pk
        );
        await prisma.$executeRawUnsafe(
          `UPDATE "StudioConfig" SET "superAdminPasskeysJson" = $1 WHERE "id" = 1`,
          JSON.stringify(updatedSuper)
        );

        const superUser = config.superAdminUsername || "fr4nce";
        const superPass = config.superAdminPassword || "yeshua77377";
        const token = buildSessionToken("superadmin", superUser, superPass);
        const res = NextResponse.json({
          success: true,
          role: "superadmin",
          username: superUser,
          displayName: superUser,
          message: "Autenticado como SuperAdmin via Passkey!",
        });
        res.cookies.set("lash_admin_session", token, {
          httpOnly: true,
          path: "/",
          maxAge: 60 * 60 * 24 * 14, // 14 days
          sameSite: "lax",
        });
        return res;
      }

      // Update counter for admin
      const updatedPasskeys = adminPasskeys.map((pk) =>
        pk.id === matched.id
          ? {
              ...pk,
              counter:
                verification.authenticationInfo.newCounter ?? pk.counter,
            }
          : pk
      );
      await prisma.$executeRawUnsafe(
        `UPDATE "StudioConfig" SET "passkeysJson" = $1 WHERE "id" = 1`,
        JSON.stringify(updatedPasskeys)
      );

      const token = buildSessionToken(
        "admin",
        config.adminUsername,
        config.adminPassword
      );
      const res = NextResponse.json({
        success: true,
        role: "admin",
        username: config.adminUsername,
        displayName: config.professionalName || config.adminUsername,
        message: "Autenticado via Passkey!",
      });
      res.cookies.set("lash_admin_session", token, {
        httpOnly: true,
        path: "/",
        maxAge: 60 * 60 * 24 * 14, // 14 days
        sameSite: "lax",
      });
      return res;
    }

    if (action === "logout") {
      const res = NextResponse.json({ success: true });
      res.cookies.delete("lash_admin_session");
      return res;
    }

    if (action === "request_password_recovery") {
      const config = await getStudioConfigRow();
      if (!config) {
        return NextResponse.json(
          { error: "Configuração não encontrada." },
          { status: 404 }
        );
      }

      const identifier = String(body.identifier || "").trim().toLowerCase();
      if (!identifier) {
        return NextResponse.json(
          {
            error:
              "Informe o e-mail ou nome de usuário cadastrado na sua conta.",
          },
          { status: 400 }
        );
      }

      const adminUser = (config.adminUsername || "admin").trim().toLowerCase();
      const adminEmail = (config.adminEmail || "").trim().toLowerCase();
      const superUser = (config.superAdminUsername || "fr4nce")
        .trim()
        .toLowerCase();
      const superEmail = (config.superAdminEmail || "").trim().toLowerCase();

      let targetRole: "admin" | "superadmin" | null = null;
      let targetEmail = "";
      let targetUsername = "";

      if (
        identifier === superUser ||
        (superEmail && identifier === superEmail)
      ) {
        targetRole = "superadmin";
        targetEmail = (config.superAdminEmail || "").trim();
        targetUsername = config.superAdminUsername || "fr4nce";
      } else if (
        identifier === adminUser ||
        (adminEmail && identifier === adminEmail)
      ) {
        targetRole = "admin";
        targetEmail = (config.adminEmail || "").trim();
        targetUsername = config.adminUsername || "admin";
      }

      if (!targetRole) {
        return NextResponse.json(
          {
            error:
              "Nenhuma conta encontrada com esse e-mail ou usuário. Verifique os dados informados.",
          },
          { status: 404 }
        );
      }

      if (!targetEmail) {
        return NextResponse.json(
          {
            error:
              "Esta conta ainda não possui um e-mail de recuperação cadastrado. Peça ao gestor do sistema (SuperAdmin) para cadastrar seu e-mail.",
          },
          { status: 400 }
        );
      }

      // Generate 6-digit recovery OTP
      const code = String(crypto.randomInt(100000, 999999));
      const clientIp = getClientIp(req);
      passwordRecoveryMap.set(clientIp, {
        code,
        expiresAt: Date.now() + RECOVERY_TTL_MS,
        attempts: 0,
        role: targetRole,
      });

      const studioTitle = config.studioName || "Isabele Lash Designer";
      const roleLabel =
        targetRole === "superadmin"
          ? "Gestor do Sistema (SuperAdmin)"
          : "Painel da Profissional (Admin)";
      const html = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 460px; margin: 0 auto; padding: 28px 24px; background-color: #FAF8F5; border-radius: 24px; border: 1px solid #E5E0D8; color: #111111;">
          <span style="font-size: 10px; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; color: #78716C;">RECUPERAÇÃO DE ACESSO • ${roleLabel.toUpperCase()}</span>
          <h2 style="margin: 6px 0 12px; font-size: 20px; font-weight: 800; color: #111111;">${studioTitle}</h2>
          <p style="font-size: 13px; color: #57534E; line-height: 1.5; margin-bottom: 20px;">
            Recebemos uma solicitação para redefinir a senha da sua conta. Utilize o código de 6 dígitos abaixo (válido por 10 minutos):
          </p>
          <div style="background-color: #141519; color: #FFFFFF; border-radius: 16px; padding: 18px; text-align: center; font-size: 28px; font-weight: 800; letter-spacing: 0.28em; margin-bottom: 18px;">
            ${code}
          </div>
          <p style="font-size: 12px; color: #78716C; line-height: 1.5; margin: 0;">
            Seu usuário é: <strong style="color: #111111;">${targetUsername}</strong><br/>
            Se você não solicitou este código, ignore este e-mail com segurança.
          </p>
        </div>
      `;

      try {
        await sendRecoveryEmail({
          to: targetEmail,
          studioName: studioTitle,
          subject: `Código de Recuperação (${code}) - ${studioTitle}`,
          text: `Seu código de recuperação (${roleLabel} - ${studioTitle}) é: ${code}. Usuário: ${targetUsername}. Válido por 10 minutos.`,
          html,
          config,
        });
      } catch (err: unknown) {
        console.error("Erro ao enviar email de recuperação:", err);
        return NextResponse.json(
          {
            error:
              (err as { message?: string })?.message ||
              "Falha ao enviar e-mail pelo provedor SMTP do sistema.",
          },
          { status: 500 }
        );
      }

      return NextResponse.json({
        success: true,
        maskedEmail: maskEmail(targetEmail),
        role: targetRole,
        message: `Código enviado para ${maskEmail(targetEmail)}!`,
      });
    }

    if (action === "verify_password_recovery") {
      const clientIp = getClientIp(req);
      const entry = passwordRecoveryMap.get(clientIp);
      if (!entry || entry.expiresAt < Date.now()) {
        return NextResponse.json(
          {
            error:
              "Código expirado ou inexistente. Solicite um novo código por e-mail.",
          },
          { status: 400 }
        );
      }

      if (entry.attempts >= 5) {
        passwordRecoveryMap.delete(clientIp);
        return NextResponse.json(
          {
            error:
              "Muitas tentativas incorretas. Solicite um novo código por e-mail.",
          },
          { status: 429 }
        );
      }

      const inputCode = String(body.code || "").trim();
      const newPassword = String(body.newPassword || "").trim();
      const newUsername = String(body.newUsername || "").trim();
      const disablePasskey2FA = Boolean(body.disablePasskey2FA);

      if (!safeCompare(inputCode, entry.code)) {
        entry.attempts += 1;
        passwordRecoveryMap.set(clientIp, entry);
        return NextResponse.json(
          { error: "Código de 6 dígitos inválido." },
          { status: 401 }
        );
      }

      if (newPassword.length < 4) {
        return NextResponse.json(
          { error: "A nova senha deve ter pelo menos 4 caracteres." },
          { status: 400 }
        );
      }

      const config = await getStudioConfigRow();
      if (!config) {
        return NextResponse.json(
          { error: "Configuração não encontrada." },
          { status: 404 }
        );
      }

      const targetRole = entry.role;

      if (targetRole === "superadmin") {
        const finalSuperUser =
          newUsername || config.superAdminUsername || "fr4nce";
        if (disablePasskey2FA) {
          await prisma.$executeRawUnsafe(
            `UPDATE "StudioConfig" SET "superAdminUsername" = $1, "superAdminPassword" = $2, "superAdminRequire2FA" = false WHERE "id" = 1`,
            finalSuperUser,
            newPassword
          );
        } else {
          await prisma.$executeRawUnsafe(
            `UPDATE "StudioConfig" SET "superAdminUsername" = $1, "superAdminPassword" = $2 WHERE "id" = 1`,
            finalSuperUser,
            newPassword
          );
        }

        passwordRecoveryMap.delete(clientIp);
        loginAttemptsMap.delete(clientIp);

        const token = buildSessionToken(
          "superadmin",
          finalSuperUser,
          newPassword
        );
        const res = NextResponse.json({
          success: true,
          role: "superadmin",
          username: finalSuperUser,
          displayName: finalSuperUser,
          message: "Senha de SuperAdmin redefinida e acesso liberado!",
        });
        res.cookies.set("lash_admin_session", token, {
          httpOnly: true,
          path: "/",
          maxAge: 60 * 60 * 24 * 14,
          sameSite: "lax",
        });
        return res;
      }

      const finalUsername = newUsername || config.adminUsername || "admin";

      if (disablePasskey2FA) {
        await prisma.$executeRawUnsafe(
          `UPDATE "StudioConfig" SET "adminUsername" = $1, "adminPassword" = $2, "requirePasskey2FA" = false WHERE "id" = 1`,
          finalUsername,
          newPassword
        );
      } else {
        await prisma.$executeRawUnsafe(
          `UPDATE "StudioConfig" SET "adminUsername" = $1, "adminPassword" = $2 WHERE "id" = 1`,
          finalUsername,
          newPassword
        );
      }

      passwordRecoveryMap.delete(clientIp);
      loginAttemptsMap.delete(clientIp);

      const token = buildSessionToken("admin", finalUsername, newPassword);
      const res = NextResponse.json({
        success: true,
        role: "admin",
        username: finalUsername,
        displayName: config.professionalName || finalUsername,
        message: "Senha redefinida e acesso liberado!",
      });
      res.cookies.set("lash_admin_session", token, {
        httpOnly: true,
        path: "/",
        maxAge: 60 * 60 * 24 * 14, // 14 days
        sameSite: "lax",
      });
      return res;
    }

    // All subsequent actions require authentication
    const authRole = await getAuthRole(req, true);
    if (!authRole) {
      return NextResponse.json(
        { error: "Sessão expirada. Faça login novamente." },
        { status: 401 }
      );
    }

    if (action === "mutate_weekly_slots") {
      const result = await prisma.$transaction(async (tx) =>
        executeWeeklySlotsMutation(
          {
            acquireLock: () => acquireWeeklySlotsLock(tx),
            findStudioConfigForUpdate: async () => {
              const rows = await tx.$queryRawUnsafe<
                Array<{ availableSlotsJson: string; weeklySlotsJson: string }>
              >(
                `SELECT "availableSlotsJson", "weeklySlotsJson" FROM "StudioConfig" WHERE "id" = 1 FOR UPDATE`
              );
              return rows[0] ?? null;
            },
            updateWeeklySlotsJson: async (weeklySlotsJson) => {
              await tx.studioConfig.update({
                where: { id: 1 },
                data: { weeklySlotsJson },
              });
            },
          },
          {
            operation: body.operation,
            operations: body.operations,
          }
        )
      );

      if ("error" in result) {
        return NextResponse.json(
          { error: result.error },
          { status: result.status }
        );
      }

      return NextResponse.json(
        {
          success: true,
          weeklySlots: result.weeklySlots,
          availableSlots: result.availableSlots,
          message: "Horários atualizados!",
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    if (action === "save_push_subscription") {
      const subscription = body.subscription as {
        endpoint?: unknown;
        keys?: { p256dh?: unknown; auth?: unknown };
      };
      const endpoint = String(subscription?.endpoint || "");
      const p256dh = String(subscription?.keys?.p256dh || "");
      const auth = String(subscription?.keys?.auth || "");

      try {
        const url = new URL(endpoint);
        if (url.protocol !== "https:" || !p256dh || !auth) throw new Error();
      } catch {
        return NextResponse.json(
          { error: "Inscrição de notificação inválida." },
          { status: 400 }
        );
      }

      await prisma.pushSubscription.upsert({
        where: { endpoint },
        create: { endpoint, p256dh, auth, role: authRole },
        update: { p256dh, auth, role: authRole },
      });
      return NextResponse.json({ success: true });
    }

    if (action === "remove_push_subscription") {
      const endpoint = String(body.endpoint || "");
      if (endpoint) {
        await prisma.pushSubscription.deleteMany({ where: { endpoint } });
      }
      return NextResponse.json({ success: true });
    }

    if (action === "passkey_register_options") {
      const config = await getStudioConfigRow();
      if (!config) {
        return NextResponse.json(
          { error: "Configuração não encontrada." },
          { status: 404 }
        );
      }

      const targetRole =
        authRole === "superadmin" && body.targetRole === "admin"
          ? "admin"
          : authRole;
      const storedPasskeys = parsePasskeys(
        targetRole === "superadmin"
          ? config.superAdminPasskeysJson
          : config.passkeysJson
      );
      const { rpID } = getRpIdAndOrigin(req);

      const options = await generateRegistrationOptions({
        rpName:
          targetRole === "superadmin"
            ? `${config.studioName || "LashGenda"} (SuperAdmin)`
            : config.studioName || "Isabele Lash Admin",
        rpID,
        userName:
          targetRole === "superadmin"
            ? config.superAdminUsername || "fr4nce"
            : config.adminUsername || "admin",
        userDisplayName:
          targetRole === "superadmin"
            ? "Gestor SuperAdmin"
            : config.professionalName || "Admin",
        attestationType: "none",
        excludeCredentials: storedPasskeys.map((pk) => ({
          id: pk.id,
          transports: pk.transports,
        })),
        authenticatorSelection: {
          authenticatorAttachment: "platform",
          residentKey: "preferred",
          userVerification: "preferred",
        },
      });

      const clientIp = getClientIp(req);
      webauthnChallengesMap.set(`reg:${clientIp}`, {
        challenge: options.challenge,
        expiresAt: Date.now() + CHALLENGE_TTL_MS,
        role: targetRole,
      });

      return NextResponse.json({ options });
    }

    if (action === "passkey_register_verify") {
      const clientIp = getClientIp(req);
      const challengeEntry = webauthnChallengesMap.get(`reg:${clientIp}`);
      if (!challengeEntry || challengeEntry.expiresAt < Date.now()) {
        return NextResponse.json(
          { error: "Desafio expirado. Tente registrar novamente." },
          { status: 400 }
        );
      }

      const config = await getStudioConfigRow();
      if (!config) {
        return NextResponse.json(
          { error: "Configuração não encontrada." },
          { status: 404 }
        );
      }

      const { rpID, origin } = getRpIdAndOrigin(req);
      const verification = await verifyRegistrationResponse({
        response: body.credential,
        expectedChallenge: challengeEntry.challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        requireUserVerification: false,
      });

      if (!verification.verified || !verification.registrationInfo) {
        return NextResponse.json(
          { error: "Não foi possível validar a Passkey." },
          { status: 400 }
        );
      }

      const targetRole = challengeEntry.role || authRole;
      webauthnChallengesMap.delete(`reg:${clientIp}`);

      const {
        credential,
        credentialDeviceType,
        credentialBackedUp,
      } = verification.registrationInfo;

      const storedPasskeys = parsePasskeys(
        targetRole === "superadmin"
          ? config.superAdminPasskeysJson
          : config.passkeysJson
      );
      const deviceLabel =
        String(body.deviceName || "").trim() ||
        `Passkey #${storedPasskeys.length + 1}`;

      const newPasskey: StoredPasskey = {
        id: credential.id,
        publicKey: Buffer.from(credential.publicKey).toString("base64url"),
        counter: credential.counter,
        deviceType: credentialDeviceType,
        backedUp: credentialBackedUp,
        transports: credential.transports,
        name: deviceLabel,
        createdAt: new Date().toISOString(),
      };

      const nextList = [
        ...storedPasskeys.filter((p) => p.id !== newPasskey.id),
        newPasskey,
      ];

      if (targetRole === "superadmin") {
        await prisma.$executeRawUnsafe(
          `UPDATE "StudioConfig" SET "superAdminPasskeysJson" = $1 WHERE "id" = 1`,
          JSON.stringify(nextList)
        );
      } else {
        await prisma.$executeRawUnsafe(
          `UPDATE "StudioConfig" SET "passkeysJson" = $1 WHERE "id" = 1`,
          JSON.stringify(nextList)
        );
      }

      return NextResponse.json({
        success: true,
        message: "Passkey (FaceID / Biometria) cadastrada com sucesso!",
      });
    }

    if (action === "passkey_delete") {
      const passkeyId = String(body.passkeyId || "");
      const targetRole =
        authRole === "superadmin" && body.targetRole === "admin"
          ? "admin"
          : authRole;
      const config = await getStudioConfigRow();

      if (targetRole === "superadmin") {
        const storedPasskeys = parsePasskeys(config?.superAdminPasskeysJson);
        const nextList = storedPasskeys.filter((pk) => pk.id !== passkeyId);
        const nextRequire2FA =
          nextList.length > 0 && Boolean(config?.superAdminRequire2FA);

        await prisma.$executeRawUnsafe(
          `UPDATE "StudioConfig" SET "superAdminPasskeysJson" = $1, "superAdminRequire2FA" = $2 WHERE "id" = 1`,
          JSON.stringify(nextList),
          nextRequire2FA
        );
      } else {
        const storedPasskeys = parsePasskeys(config?.passkeysJson);
        const nextList = storedPasskeys.filter((pk) => pk.id !== passkeyId);
        const nextRequire2FA =
          nextList.length > 0 && Boolean(config?.requirePasskey2FA);

        await prisma.$executeRawUnsafe(
          `UPDATE "StudioConfig" SET "passkeysJson" = $1, "requirePasskey2FA" = $2 WHERE "id" = 1`,
          JSON.stringify(nextList),
          nextRequire2FA
        );
      }

      return NextResponse.json({
        success: true,
        message: "Passkey removida!",
      });
    }

    if (action === "passkey_toggle_2fa") {
      const enabled = Boolean(body.requirePasskey2FA);
      const targetRole =
        authRole === "superadmin" && body.targetRole === "admin"
          ? "admin"
          : authRole;
      const config = await getStudioConfigRow();

      if (targetRole === "superadmin") {
        const storedPasskeys = parsePasskeys(config?.superAdminPasskeysJson);
        if (enabled && storedPasskeys.length === 0) {
          return NextResponse.json(
            { error: "Cadastre ao menos 1 Passkey antes de exigir 2FA." },
            { status: 400 }
          );
        }
        await prisma.$executeRawUnsafe(
          `UPDATE "StudioConfig" SET "superAdminRequire2FA" = $1 WHERE "id" = 1`,
          enabled
        );
      } else {
        const storedPasskeys = parsePasskeys(config?.passkeysJson);
        if (enabled && storedPasskeys.length === 0) {
          return NextResponse.json(
            { error: "Cadastre ao menos 1 Passkey antes de exigir 2FA." },
            { status: 400 }
          );
        }
        await prisma.$executeRawUnsafe(
          `UPDATE "StudioConfig" SET "requirePasskey2FA" = $1 WHERE "id" = 1`,
          enabled
        );
      }

      return NextResponse.json({
        success: true,
        message: enabled
          ? "2FA obrigatório com Passkey ativado!"
          : "Login rápido com Passkey mantido (2FA obrigatório desativado).",
      });
    }

    if (action === "test_recovery_email") {
      if (authRole !== "superadmin") {
        return NextResponse.json(
          { error: "Apenas o SuperAdmin pode configurar e testar o SMTP." },
          { status: 403 }
        );
      }

      const current = await getStudioConfigRow();
      if (!current) {
        return NextResponse.json(
          { error: "Configuração não encontrada." },
          { status: 404 }
        );
      }

      const smtpHost = String(
        body.smtpHost ?? current.smtpHost ?? "smtp.gmail.com"
      ).trim();
      const smtpPort = Number(body.smtpPort ?? current.smtpPort ?? 465);
      const rawSmtpUser = String(
        body.smtpUser ?? current.smtpUser ?? ""
      ).trim();
      const smtpUser = rawSmtpUser.includes("@")
        ? rawSmtpUser
        : current.superAdminEmail || "guilhermefrance9@gmail.com";
      const smtpPass = String(body.smtpPass ?? current.smtpPass ?? "").trim();

      const targetEmail = String(
        body.testDestinationEmail ||
          body.superAdminEmail ||
          body.adminEmail ||
          smtpUser
      ).trim();

      if (!targetEmail) {
        return NextResponse.json(
          { error: "Informe um e-mail de destino para o teste." },
          { status: 400 }
        );
      }

      await prisma.$executeRawUnsafe(
        `UPDATE "StudioConfig" SET "smtpHost" = $1, "smtpPort" = $2, "smtpUser" = $3, "smtpPass" = $4 WHERE "id" = 1`,
        smtpHost,
        smtpPort,
        smtpUser,
        smtpPass
      );

      const studioTitle = current.studioName || "Isabele Lash Designer";
      try {
        await sendRecoveryEmail({
          to: targetEmail,
          studioName: studioTitle,
          subject: `Teste de Provedor SMTP - ${studioTitle}`,
          text: `Tudo certo! O provedor SMTP do sistema (${studioTitle}) está configurado e enviando e-mails perfeitamente.`,
          html: `
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 460px; margin: 0 auto; padding: 28px 24px; background-color: #FAF8F5; border-radius: 24px; border: 1px solid #E5E0D8; color: #111111;">
              <span style="font-size: 10px; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; color: #10B981;">PROVEDOR SMTP ATIVO</span>
              <h2 style="margin: 6px 0 12px; font-size: 20px; font-weight: 800; color: #111111;">${studioTitle}</h2>
              <p style="font-size: 13px; color: #57534E; line-height: 1.5; margin: 0;">
                O provedor SMTP (<strong>${smtpUser}</strong>) enviou este e-mail de teste com sucesso para <strong>${targetEmail}</strong>.
              </p>
            </div>
          `,
          config: { smtpHost, smtpPort, smtpUser, smtpPass },
        });
      } catch (err: unknown) {
        return NextResponse.json(
          {
            error:
              (err as { message?: string })?.message ||
              "Erro ao conectar ao servidor SMTP. Verifique o usuário e a Senha de App.",
          },
          { status: 500 }
        );
      }

      return NextResponse.json({
        success: true,
        message: `E-mail de teste enviado para ${targetEmail}!`,
      });
    }

    if (action === "update_config") {
      const {
        studioName,
        professionalName,
        tagline,
        bio,
        address,
        whatsapp,
        instagram,
        logoUrl,
        coverUrl,
        badges,
        themeMode,
        minAdvanceHours,
        availableSlots,
        weeklySlots,
        portfolio,
        whatsappMessageTemplate,
        adminUsername,
        adminPassword,
        adminEmail,
        superAdminUsername,
        superAdminPassword,
        superAdminEmail,
        smtpHost,
        smtpPort,
        smtpUser,
        smtpPass,
      } = body;

      const { newUsername, newPassword, newSuperUser, newSuperPass } =
        await prisma.$transaction(async (tx) => {
          if (weeklySlots !== undefined || Array.isArray(availableSlots)) {
            await acquireWeeklySlotsLock(tx);
          }

          const rows = await tx.$queryRawUnsafe<FullStudioConfigRow[]>(
            `SELECT * FROM "StudioConfig" WHERE "id" = 1 FOR UPDATE`
          );
          const current = rows[0] ?? null;
          const isSuperAdmin = authRole === "superadmin";
          const nextUsername =
            adminUsername?.trim() || current?.adminUsername || "isabele";
          const nextPassword =
            adminPassword || current?.adminPassword || "Deus2006.";
          const nextSuperUser = isSuperAdmin
            ? superAdminUsername?.trim() ||
              current?.superAdminUsername ||
              "fr4nce"
            : current?.superAdminUsername || "fr4nce";
          const nextSuperPass = isSuperAdmin
            ? superAdminPassword || current?.superAdminPassword || "yeshua77377"
            : current?.superAdminPassword || "yeshua77377";

          await tx.studioConfig.update({
            where: { id: 1 },
            data: {
              studioName: studioName ?? current?.studioName,
              professionalName: professionalName ?? current?.professionalName,
              tagline: tagline ?? current?.tagline,
              bio: bio ?? current?.bio,
              address: address ?? current?.address,
              whatsapp: whatsapp ? normalizePhone(whatsapp) : current?.whatsapp,
              instagram: instagram ?? current?.instagram,
              logoUrl: logoUrl ?? current?.logoUrl,
              coverUrl: coverUrl ?? current?.coverUrl,
              badgesJson: Array.isArray(badges)
                ? JSON.stringify(badges)
                : current?.badgesJson,
              themeMode: themeMode ?? current?.themeMode,
              minAdvanceHours:
                typeof minAdvanceHours === "number"
                  ? minAdvanceHours
                  : current?.minAdvanceHours,
              ...(Array.isArray(availableSlots)
                ? {
                    availableSlotsJson: JSON.stringify(
                      normalizeSlots(availableSlots)
                    ),
                  }
                : {}),
              ...(weeklySlots !== undefined
                ? {
                    weeklySlotsJson: JSON.stringify(
                      normalizeWeeklySlots(weeklySlots) ??
                        parseWeeklySlots(current?.weeklySlotsJson)
                    ),
                  }
                : {}),
              portfolioJson: Array.isArray(portfolio)
                ? JSON.stringify(portfolio)
                : current?.portfolioJson,
              whatsappMessageTemplate:
                whatsappMessageTemplate ?? current?.whatsappMessageTemplate,
              adminUsername: nextUsername,
              adminPassword: nextPassword,
            },
          });

          const nextAdminEmail =
            adminEmail !== undefined
              ? String(adminEmail).trim()
              : current?.adminEmail || "";
          const nextSuperEmail =
            isSuperAdmin && superAdminEmail !== undefined
              ? String(superAdminEmail).trim()
              : current?.superAdminEmail || "guilhermefrance9@gmail.com";
          const nextSmtpHost =
            isSuperAdmin && smtpHost !== undefined
              ? String(smtpHost).trim() || "smtp.gmail.com"
              : current?.smtpHost || "smtp.gmail.com";
          const nextSmtpPort =
            isSuperAdmin && smtpPort !== undefined
              ? Number(smtpPort) || 465
              : current?.smtpPort || 465;
          const rawSmtpUser =
            isSuperAdmin && smtpUser !== undefined
              ? String(smtpUser).trim()
              : current?.smtpUser || "";
          const nextSmtpUser = rawSmtpUser.includes("@")
            ? rawSmtpUser
            : current?.smtpUser || nextSuperEmail;
          const nextSmtpPass =
            isSuperAdmin && smtpPass !== undefined
              ? String(smtpPass).trim()
              : current?.smtpPass || "";

          await tx.$executeRawUnsafe(
            `UPDATE "StudioConfig" SET "adminEmail" = $1, "superAdminUsername" = $2, "superAdminPassword" = $3, "superAdminEmail" = $4, "smtpHost" = $5, "smtpPort" = $6, "smtpUser" = $7, "smtpPass" = $8 WHERE "id" = 1`,
            nextAdminEmail,
            nextSuperUser,
            nextSuperPass,
            nextSuperEmail,
            nextSmtpHost,
            nextSmtpPort,
            nextSmtpUser,
            nextSmtpPass
          );

          return {
            newUsername: nextUsername,
            newPassword: nextPassword,
            newSuperUser: nextSuperUser,
            newSuperPass: nextSuperPass,
          };
        });

      const token =
        authRole === "superadmin"
          ? buildSessionToken("superadmin", newSuperUser, newSuperPass)
          : buildSessionToken("admin", newUsername, newPassword);

      const res = NextResponse.json({
        success: true,
        message: "Configurações salvas com sucesso!",
      });
      res.cookies.set("lash_admin_session", token, {
        httpOnly: true,
        path: "/",
        maxAge: 60 * 60 * 24 * 14,
        sameSite: "lax",
      });
      return res;
    }

    // Services CRUD
    if (action === "save_service") {
      if (!body.service || typeof body.service !== "object") {
        return NextResponse.json(
          { error: "Dados do procedimento inválidos." },
          { status: 400 }
        );
      }

      const {
        id,
        name,
        category,
        description,
        price,
        duration,
        imageUrl,
        featured,
        active,
        order,
      } = body.service;
      const cleanName = typeof name === "string" ? name.trim() : "";
      const rawPrice =
        typeof price === "string" ? price.trim().replace(",", ".") : price;
      const parsedPrice =
        rawPrice === "" || rawPrice === null || rawPrice === undefined
          ? Number.NaN
          : Number(rawPrice);
      if (!cleanName || !Number.isFinite(parsedPrice) || parsedPrice < 0) {
        return NextResponse.json(
          { error: "Informe um nome e um preço válido para o procedimento." },
          { status: 400 }
        );
      }

      const imageValidation = validateServiceImageUrl(imageUrl);
      if (imageValidation.error) {
        return NextResponse.json(
          { error: imageValidation.error },
          { status: 400 }
        );
      }

      const normalizedOrder = Number.isFinite(Number(order)) ? Number(order) : 0;

      if (id) {
        await prisma.service.update({
          where: { id: Number(id) },
          data: {
            name: cleanName,
            category: category || "Extensão de Cílios",
            description: description || "",
            price: Math.round(parsedPrice * 100) / 100,
            duration: duration || "1h 30min",
            imageUrl: imageValidation.imageUrl || "",
            featured: Boolean(featured),
            active: active !== undefined ? Boolean(active) : true,
            order: normalizedOrder,
          },
        });
      } else {
        await prisma.service.create({
          data: {
            name: cleanName,
            category: category || "Extensão de Cílios",
            description: description || "",
            price: Math.round(parsedPrice * 100) / 100,
            duration: duration || "1h 30min",
            imageUrl: imageValidation.imageUrl || "",
            featured: Boolean(featured),
            active: active !== undefined ? Boolean(active) : true,
            order: normalizedOrder,
          },
        });
      }
      return NextResponse.json({ success: true, message: "Procedimento salvo!" });
    }

    if (action === "delete_service") {
      await prisma.service.delete({ where: { id: Number(body.id) } });
      return NextResponse.json({ success: true, message: "Procedimento removido!" });
    }

    if (action === "reorder_services") {
      const orderedIds = parseServiceOrderIds(body.orderedIds);
      if (!orderedIds) {
        return NextResponse.json(
          { error: "Lista de ordenação de procedimentos inválida." },
          { status: 400 }
        );
      }

      const updatedServices = await prisma.$transaction(async (tx) => {
        const existing = await tx.service.findMany({
          select: { id: true },
          orderBy: [{ order: "asc" }, { id: "asc" }],
        });
        const updates = buildServiceOrderUpdates(
          orderedIds,
          existing.map((item) => item.id)
        );
        for (const item of updates) {
          await tx.service.update({
            where: { id: item.id },
            data: { order: item.order },
          });
        }
        return tx.service.findMany({
          orderBy: [{ order: "asc" }, { id: "asc" }],
        });
      });

      return NextResponse.json({
        success: true,
        services: updatedServices,
        message: "Ordem do catálogo atualizada!",
      });
    }

    // Links CRUD
    if (action === "save_link") {
      if (!body.link || typeof body.link !== "object") {
        return NextResponse.json(
          { error: "Dados do botão inválidos." },
          { status: 400 }
        );
      }
      const { id, title, subtitle, url, icon, highlight, active, order } = body.link;
      const cleanTitle = typeof title === "string" ? title.trim() : "";
      const cleanUrl = typeof url === "string" ? url.trim() : "";
      if (!cleanTitle || !cleanUrl) {
        return NextResponse.json(
          { error: "Título e URL/destino do botão são obrigatórios." },
          { status: 400 }
        );
      }
      if (id) {
        await prisma.linkItem.update({
          where: { id: Number(id) },
          data: {
            title: cleanTitle,
            subtitle: subtitle || "",
            url: cleanUrl,
            icon: icon || "sparkles",
            highlight: Boolean(highlight),
            active: active !== undefined ? Boolean(active) : true,
            order: Number(order || 0),
          },
        });
      } else {
        await prisma.linkItem.create({
          data: {
            title: cleanTitle,
            subtitle: subtitle || "",
            url: cleanUrl,
            icon: icon || "sparkles",
            highlight: Boolean(highlight),
            active: active !== undefined ? Boolean(active) : true,
            order: Number(order || 0),
          },
        });
      }
      return NextResponse.json({ success: true, message: "Botão do Linktree salvo!" });
    }

    if (action === "delete_link") {
      await prisma.linkItem.delete({ where: { id: Number(body.id) } });
      return NextResponse.json({ success: true, message: "Botão removido!" });
    }

    // Appointments management
    if (action === "update_appointment_status") {
      try {
        const result = await prisma.$transaction(async (tx) => {
          const apptId = Number(body.id);
          const previousAppt = Number.isInteger(apptId) && apptId > 0
            ? await tx.appointment.findUnique({
                where: { id: apptId },
                select: {
                  id: true,
                  status: true,
                  clientId: true,
                  clientPhone: true,
                  serviceName: true,
                  loyaltyFreeMaintenanceUsed: true,
                },
              })
            : null;

          const statusResult = await executeAppointmentStatusUpdate(
            {
              acquireSlotLock: (date, time) =>
                acquireAppointmentSlotLock(tx, date, time),
              findAppointmentById: (id) =>
                tx.appointment.findUnique({
                  where: { id },
                  select: { id: true, date: true, time: true, status: true },
                }),
              findConflictingAppointment: ({ excludeId, date, time }) =>
                tx.appointment.findFirst({
                  where: {
                    id: { not: excludeId },
                    date,
                    time,
                    status: { in: [...ACTIVE_APPOINTMENT_STATUSES] },
                  },
                  select: { id: true },
                }),
              updateAppointmentStatus: (id, data) =>
                tx.appointment.update({ where: { id }, data }),
            },
            {
              id: body.id,
              status: body.status,
              cancelReason: body.cancelReason,
            }
          );

          if ("error" in statusResult) {
            return statusResult;
          }

          const nextStatus = typeof body.status === "string" ? body.status.trim() : "";
          let loyaltyToken = null;
          let loyaltyAlreadyRedeemed = false;
          let loyaltyRefunded = false;

          if (nextStatus === "concluido") {
            const tokenRes = await ensureOrCreateAppointmentLoyaltyToken(tx, apptId);
            if (tokenRes.ok) {
              loyaltyToken = tokenRes.token;
              loyaltyAlreadyRedeemed = tokenRes.alreadyRedeemed;
            }
          } else {
            await tx.loyaltyToken.updateMany({
              where: { appointmentId: apptId, status: "pendente" },
              data: { status: "cancelado" },
            });

            // Refund free procedure credit if a scheduled free appointment is canceled
            if (
              nextStatus === "cancelado" &&
              previousAppt &&
              previousAppt.status === "agendado" &&
              previousAppt.loyaltyFreeMaintenanceUsed
            ) {
              await tx.appointment.update({
                where: { id: apptId },
                data: { loyaltyFreeMaintenanceUsed: false },
              });
              const targetClient = previousAppt.clientId
                ? await tx.client.findUnique({
                    where: { id: previousAppt.clientId },
                  })
                : previousAppt.clientPhone
                ? await tx.client.findUnique({
                    where: {
                      phone: normalizeClientPhone(previousAppt.clientPhone),
                    },
                  })
                : null;
              if (targetClient) {
                await tx.client.update({
                  where: { id: targetClient.id },
                  data: {
                    freeMaintenancesAvailable: { increment: 1 },
                    freeMaintenancesRedeemed: Math.max(
                      0,
                      targetClient.freeMaintenancesRedeemed - 1
                    ),
                  },
                });
                await tx.loyaltyEvent.create({
                  data: {
                    clientId: targetClient.id,
                    type: "reward_refunded",
                    deltaStamps: 0,
                    deltaRewards: 1,
                    appointmentId: apptId,
                    tokenId: null,
                    serviceName: previousAppt.serviceName,
                    note: "Crédito devolvido automaticamente após cancelamento pela profissional",
                  },
                });
                loyaltyRefunded = true;
              }
            }
          }

          return {
            ok: true as const,
            loyaltyToken,
            loyaltyAlreadyRedeemed,
            loyaltyRefunded,
          };
        });
        if ("error" in result) {
          return NextResponse.json(
            { error: result.error },
            { status: result.status }
          );
        }
        const qrRedeemOrigin = resolveQrRedeemOrigin(req.url);
        return NextResponse.json({
          success: true,
          message:
            body.status === "concluido" && result.loyaltyToken && !result.loyaltyAlreadyRedeemed
              ? "Atendimento concluído e QR Code Fidelidade gerado!"
              : "Status do agendamento atualizado!",
          loyaltyToken: result.loyaltyToken
            ? {
                ...result.loyaltyToken,
                ...(qrRedeemOrigin ? { redeemOrigin: qrRedeemOrigin } : {}),
              }
            : null,
          loyaltyAlreadyRedeemed: result.loyaltyAlreadyRedeemed,
        });
      } catch (err) {
        if (isUniqueSlotConstraintError(err)) {
          return NextResponse.json(
            { error: REACTIVATE_SLOT_CONFLICT_MESSAGE },
            { status: 409 }
          );
        }
        throw err;
      }
    }

    if (action === "update_appointment") {
      try {
        const result = await prisma.$transaction((tx) =>
          executeAdminAppointmentUpdate(
            {
              acquireSlotLock: (date, time) =>
                acquireAppointmentSlotLock(tx, date, time),
              findAppointmentById: (id) =>
                tx.appointment.findUnique({ where: { id } }),
              findServiceById: (id) =>
                tx.service.findUnique({ where: { id } }),
              findRemovalAddonPrice: async () => {
                const allServices = await tx.service.findMany({
                  select: { id: true, name: true, price: true, active: true },
                });
                return resolveRemovalAddon(allServices).price;
              },
              findConflictingAppointment: ({ excludeId, date, time }) =>
                tx.appointment.findFirst({
                  where: {
                    id: { not: excludeId },
                    date,
                    time,
                    status: { in: [...ACTIVE_APPOINTMENT_STATUSES] },
                  },
                  select: { id: true },
                }),
              updateAppointment: async (id, data) => {
                const clientRecord = await upsertClientByPhone(tx, {
                  phone: data.clientPhone,
                  name: data.clientName,
                  address: data.clientAddress,
                  notes: data.clientNotes,
                });
                return tx.appointment.update({
                  where: { id },
                  data: {
                    ...(data.serviceId !== null
                      ? { service: { connect: { id: data.serviceId } } }
                      : {}),
                    ...(clientRecord
                      ? { client: { connect: { id: clientRecord.id } } }
                      : { client: { disconnect: true } }),
                    serviceName: data.serviceName,
                    price: data.price,
                    duration: data.duration,
                    date: data.date,
                    time: data.time,
                    clientName: data.clientName,
                    clientPhone: data.clientPhone,
                    clientAddress: data.clientAddress,
                    clientNotes: data.clientNotes,
                  },
                });
              },
            },
            {
              id: body.id,
              serviceId: body.serviceId,
              price: body.price,
              date: body.date,
              time: body.time,
              clientName: body.clientName,
              clientPhone: body.clientPhone,
              clientAddress: body.clientAddress,
              clientNotes: body.clientNotes,
              includeRemoval: body.includeRemoval,
            }
          )
        );
        if ("error" in result) {
          return NextResponse.json(
            { error: result.error },
            { status: result.status }
          );
        }
        return NextResponse.json({
          success: true,
          appointment: result.appointment,
          message: "Agendamento atualizado com sucesso!",
        });
      } catch (err) {
        if (isUniqueSlotConstraintError(err)) {
          return NextResponse.json(
            { error: SLOT_ALREADY_BOOKED_MESSAGE },
            { status: 409 }
          );
        }
        throw err;
      }
    }

    if (action === "create_manual_appointment") {
      try {
        const result = await prisma.$transaction((tx) =>
          executeManualAppointmentCreate(
            {
              acquireSlotLock: (date, time) =>
                acquireAppointmentSlotLock(tx, date, time),
              findServiceById: (id) =>
                tx.service.findUnique({ where: { id } }),
              findRemovalAddonPrice: async () => {
                const allServices = await tx.service.findMany({
                  select: { id: true, name: true, price: true, active: true },
                });
                return resolveRemovalAddon(allServices).price;
              },
              findConflictingAppointment: ({ date, time }) =>
                tx.appointment.findFirst({
                  where: {
                    date,
                    time,
                    status: { in: [...ACTIVE_APPOINTMENT_STATUSES] },
                  },
                  select: { id: true },
                }),
              createAppointment: async (data) => {
                const clientRecord = await upsertClientByPhone(tx, {
                  phone: data.clientPhone,
                  name: data.clientName,
                  address: data.clientAddress,
                  notes: data.clientNotes,
                });
                return tx.appointment.create({
                  data: {
                    service: { connect: { id: data.serviceId } },
                    ...(clientRecord
                      ? { client: { connect: { id: clientRecord.id } } }
                      : {}),
                    serviceName: data.serviceName,
                    price: data.price,
                    duration: data.duration,
                    date: data.date,
                    time: data.time,
                    clientName: data.clientName,
                    clientPhone: data.clientPhone,
                    clientAddress: data.clientAddress,
                    clientNotes: data.clientNotes,
                    status: data.status,
                  },
                });
              },
            },
            {
              serviceId: body.serviceId,
              date: body.date,
              time: body.time,
              clientName: body.clientName,
              clientPhone: body.clientPhone,
              clientAddress: body.clientAddress,
              clientNotes: body.clientNotes,
              includeRemoval: body.includeRemoval,
              price: body.price,
            }
          )
        );
        if ("error" in result) {
          return NextResponse.json(
            { error: result.error },
            { status: result.status }
          );
        }
        return NextResponse.json({
          success: true,
          message: "Agendamento manual criado!",
        });
      } catch (err) {
        if (isUniqueSlotConstraintError(err)) {
          return NextResponse.json(
            { error: SLOT_ALREADY_BOOKED_MESSAGE },
            { status: 409 }
          );
        }
        throw err;
      }
    }

    if (action === "delete_appointment") {
      await prisma.appointment.delete({ where: { id: Number(body.id) } });
      return NextResponse.json({
        success: true,
        message: "Agendamento excluído permanentemente.",
      });
    }

    // Schedule Blocks / Folgas
    if (action === "add_block") {
      const validation = validateScheduleBlockInput({
        date: body.date,
        type: body.type,
        startTime: body.startTime,
        endTime: body.endTime,
        reason: body.reason,
      });
      if ("error" in validation) {
        return NextResponse.json(
          { error: validation.error },
          { status: validation.status }
        );
      }

      if (validation.data.type === "dia") {
        const existingFullDay = await prisma.scheduleBlock.findFirst({
          where: { date: validation.data.date, type: "dia" },
        });
        if (existingFullDay) {
          return NextResponse.json(
            {
              error:
                "Esta data já possui um bloqueio de dia inteiro. Edite o bloqueio existente.",
            },
            { status: 409 }
          );
        }
      }

      const block = await prisma.scheduleBlock.create({
        data: validation.data,
      });
      return NextResponse.json({
        success: true,
        message: "Bloqueio de agenda registrado!",
        block,
      });
    }

    if (action === "update_block") {
      const blockId = parseScheduleBlockId(body.id);
      if (!blockId) {
        return NextResponse.json(
          { error: "Bloqueio inválido." },
          { status: 400 }
        );
      }

      const existing = await prisma.scheduleBlock.findUnique({
        where: { id: blockId },
      });
      if (!existing) {
        return NextResponse.json(
          { error: "Bloqueio não encontrado." },
          { status: 404 }
        );
      }

      const validation = validateScheduleBlockInput({
        date: body.date,
        type: body.type,
        startTime: body.startTime,
        endTime: body.endTime,
        reason: body.reason,
      });
      if ("error" in validation) {
        return NextResponse.json(
          { error: validation.error },
          { status: validation.status }
        );
      }

      if (validation.data.type === "dia") {
        const conflictingFullDay = await prisma.scheduleBlock.findFirst({
          where: {
            date: validation.data.date,
            type: "dia",
            id: { not: blockId },
          },
        });
        if (conflictingFullDay) {
          return NextResponse.json(
            {
              error:
                "Esta data já possui um bloqueio de dia inteiro. Edite ou remova o bloqueio existente.",
            },
            { status: 409 }
          );
        }
      }

      const block = await prisma.scheduleBlock.update({
        where: { id: blockId },
        data: validation.data,
      });
      return NextResponse.json({
        success: true,
        message: "Bloqueio de agenda atualizado!",
        block,
      });
    }

    if (action === "delete_block") {
      const blockId = parseScheduleBlockId(body.id);
      if (!blockId) {
        return NextResponse.json(
          { error: "Bloqueio inválido." },
          { status: 400 }
        );
      }
      const existing = await prisma.scheduleBlock.findUnique({
        where: { id: blockId },
      });
      if (!existing) {
        return NextResponse.json(
          { error: "Bloqueio não encontrado." },
          { status: 404 }
        );
      }
      await prisma.scheduleBlock.delete({ where: { id: blockId } });
      return NextResponse.json({
        success: true,
        message: "Bloqueio removido!",
      });
    }

    // Blocked Clients
    if (action === "block_client") {
      const phone = normalizePhone(body.phone || "");
      if (phone.length < 10) {
        return NextResponse.json(
          { error: "Informe um WhatsApp válido com DDD." },
          { status: 400 }
        );
      }
      await prisma.blockedClient.upsert({
        where: { phone },
        update: {
          name: body.name || "",
          reason: body.reason || "Bloqueada pela profissional",
        },
        create: {
          phone,
          name: body.name || "",
          reason: body.reason || "Bloqueada pela profissional",
        },
      });
      return NextResponse.json({
        success: true,
        message: "Número bloqueado para novos agendamentos!",
      });
    }

    if (action === "unblock_client") {
      await prisma.blockedClient.delete({ where: { id: Number(body.id) } });
      return NextResponse.json({
        success: true,
        message: "Cliente desbloqueada!",
      });
    }

    if (action === "clear_whatsapp_events") {
      await prisma.whatsappEvent.deleteMany({});
      return NextResponse.json({
        success: true,
        message: "Histórico de avisos limpo!",
      });
    }

    if (action === "mark_notification_read") {
      const { id } = body;
      if (id) {
        await prisma.whatsappEvent.update({
          where: { id: Number(id) },
          data: { read: true },
        });
      }
      return NextResponse.json({ success: true });
    }

    if (action === "mark_all_notifications_read") {
      await prisma.whatsappEvent.updateMany({
        where: { read: false },
        data: { read: true },
      });
      return NextResponse.json({
        success: true,
        message: "Todas as notificações marcadas como lidas!",
      });
    }

    // ==================== CLIENTS & LOYALTY CARD ====================
    if (action === "save_client") {
      const id = body.id ? Number(body.id) : null;
      const name = typeof body.name === "string" ? body.name.trim() : "";
      const rawPhone = typeof body.phone === "string" ? body.phone : "";
      const phone = normalizeClientPhone(rawPhone);
      const address =
        typeof body.address === "string" ? body.address.trim() : "";
      const notes = typeof body.notes === "string" ? body.notes.trim() : "";

      if (!name) {
        return NextResponse.json(
          { error: "Informe o nome da cliente." },
          { status: 400 }
        );
      }
      if (!isValidBrazilianPhone(phone)) {
        return NextResponse.json(
          {
            error:
              "Informe um número de WhatsApp válido com DDD (10 ou 11 dígitos).",
          },
          { status: 400 }
        );
      }

      const conflict = await prisma.client.findUnique({ where: { phone } });
      if (conflict && conflict.id !== id) {
        return NextResponse.json(
          {
            error:
              "Já existe uma cliente cadastrada com este número de WhatsApp.",
          },
          { status: 409 }
        );
      }

      const saved = await prisma.$transaction(async (tx) => {
        const record = id
          ? await tx.client.update({
              where: { id },
              data: { name, phone, address, notes },
            })
          : await tx.client.create({
              data: { name, phone, address, notes },
            });

        await tx.appointment.updateMany({
          where: { clientId: null, clientPhone: phone },
          data: { clientId: record.id },
        });

        return record;
      });

      return NextResponse.json({
        success: true,
        client: saved,
        message: id
          ? "Dados da cliente atualizados!"
          : "Cliente cadastrada com sucesso!",
      });
    }

    if (action === "generate_loyalty_qr") {
      const qrRedeemOrigin = resolveQrRedeemOrigin(req.url);
      const appointmentId = body.appointmentId
        ? Number(body.appointmentId)
        : null;
      const clientId = body.clientId ? Number(body.clientId) : null;
      const serviceName =
        typeof body.serviceName === "string" ? body.serviceName.trim() : "";

      if (appointmentId && Number.isInteger(appointmentId) && appointmentId > 0) {
        const res = await prisma.$transaction((tx) =>
          ensureOrCreateAppointmentLoyaltyToken(tx, appointmentId)
        );
        if (!res.ok) {
          return NextResponse.json({ error: res.error }, { status: res.status });
        }
        return NextResponse.json({
          success: true,
          loyaltyToken: {
            ...res.token,
            ...(qrRedeemOrigin ? { redeemOrigin: qrRedeemOrigin } : {}),
          },
          alreadyRedeemed: res.alreadyRedeemed,
          message: res.alreadyRedeemed
            ? "O carimbo deste atendimento já foi resgatado pela cliente."
            : "QR Code Fidelidade pronto para escaneamento!",
        });
      }

      if (clientId && Number.isInteger(clientId) && clientId > 0) {
        const res = await prisma.$transaction((tx) =>
          createStandaloneLoyaltyToken(tx, { clientId, serviceName })
        );
        if (!res.ok) {
          return NextResponse.json({ error: res.error }, { status: res.status });
        }
        return NextResponse.json({
          success: true,
          loyaltyToken: {
            ...res.token,
            ...(qrRedeemOrigin ? { redeemOrigin: qrRedeemOrigin } : {}),
          },
          alreadyRedeemed: false,
          message: "QR Code Fidelidade avulso gerado!",
        });
      }

      return NextResponse.json(
        { error: "Informe o atendimento ou a cliente para gerar o QR Code." },
        { status: 400 }
      );
    }

    if (action === "cancel_loyalty_qr") {
      const tokenId = Number(body.tokenId);
      if (!Number.isInteger(tokenId) || tokenId <= 0) {
        return NextResponse.json({ error: "Token inválido." }, { status: 400 });
      }
      await prisma.loyaltyToken.updateMany({
        where: { id: tokenId, status: "pendente" },
        data: { status: "cancelado" },
      });
      return NextResponse.json({
        success: true,
        message: "QR Code cancelado.",
      });
    }

    if (action === "check_loyalty_token_status") {
      const qrRedeemOrigin = resolveQrRedeemOrigin(req.url);
      const tokenId = Number(body.tokenId);
      if (!Number.isInteger(tokenId) || tokenId <= 0) {
        return NextResponse.json({ error: "Token inválido." }, { status: 400 });
      }
      const token = await prisma.loyaltyToken.findUnique({
        where: { id: tokenId },
        include: { client: true },
      });
      if (!token) {
        return NextResponse.json(
          { error: "QR Code não encontrado." },
          { status: 404 }
        );
      }
      return NextResponse.json({
        success: true,
        loyaltyToken: serializeLoyaltyToken(token, qrRedeemOrigin),
        clientCounters: {
          loyaltyStampsTotal: token.client.loyaltyStampsTotal,
          loyaltyCurrentStamps: token.client.loyaltyCurrentStamps,
          freeMaintenancesAvailable: token.client.freeMaintenancesAvailable,
          freeMaintenancesRedeemed: token.client.freeMaintenancesRedeemed,
        },
      });
    }

    if (action === "adjust_client_stamps") {
      const clientId = Number(body.clientId);
      const delta = body.delta === 1 ? 1 : body.delta === -1 ? -1 : null;
      const note = typeof body.note === "string" ? body.note : "";

      if (!Number.isInteger(clientId) || clientId <= 0 || !delta) {
        return NextResponse.json(
          { error: "Dados inválidos para ajuste de selo." },
          { status: 400 }
        );
      }

      const result = await prisma.$transaction((tx) =>
        executeAdjustClientStamps(
          {
            findClientById: (id) => tx.client.findUnique({ where: { id } }),
            updateClientCounters: (id, counters) =>
              tx.client.update({ where: { id }, data: counters }),
            createLoyaltyEvent: (data) => tx.loyaltyEvent.create({ data }),
          },
          { clientId, delta, note }
        )
      );

      if (!result.ok) {
        return NextResponse.json(
          { error: result.error },
          { status: result.status }
        );
      }

      return NextResponse.json({
        success: true,
        client: result.client,
        rewardsDelta: result.rewardsDelta,
        message:
          delta === 1
            ? result.rewardsDelta > 0
              ? "Selo adicionado! Cliente completou 5 selos e ganhou 1 Procedimento Gratuito!"
              : "Selo adicionado ao cartão da cliente!"
            : "Selo removido do cartão da cliente.",
      });
    }

    if (action === "redeem_free_maintenance") {
      const appointmentId = body.appointmentId
        ? Number(body.appointmentId)
        : null;
      let clientId = body.clientId ? Number(body.clientId) : null;
      const note = typeof body.note === "string" ? body.note : "";

      const result = await prisma.$transaction(async (tx) => {
        if ((!clientId || clientId <= 0) && appointmentId && appointmentId > 0) {
          const appt = await tx.appointment.findUnique({
            where: { id: appointmentId },
          });
          if (appt) {
            if (appt.clientId) {
              clientId = appt.clientId;
            } else if (appt.clientPhone) {
              const found = await tx.client.findUnique({
                where: { phone: normalizeClientPhone(appt.clientPhone) },
              });
              if (found) clientId = found.id;
            }
          }
        }

        if (!clientId || !Number.isInteger(clientId) || clientId <= 0) {
          return {
            ok: false as const,
            status: 404,
            error: "Cliente não encontrada para resgate.",
          };
        }

        return executeRedeemFreeMaintenance(
          {
            findClientById: (id) => tx.client.findUnique({ where: { id } }),
            findAppointmentById: (id) =>
              tx.appointment.findUnique({
                where: { id },
                select: {
                  id: true,
                  clientId: true,
                  clientPhone: true,
                  serviceName: true,
                  status: true,
                  loyaltyFreeMaintenanceUsed: true,
                },
              }),
            markAppointmentFreeMaintenance: (id) =>
              tx.appointment.update({
                where: { id },
                data: {
                  price: 0,
                  loyaltyFreeMaintenanceUsed: true,
                },
              }),
            cancelPendingTokensForAppointment: (id) =>
              tx.loyaltyToken.updateMany({
                where: { appointmentId: id, status: "pendente" },
                data: { status: "cancelado" },
              }),
            updateClientCounters: (id, counters) =>
              tx.client.update({ where: { id }, data: counters }),
            createLoyaltyEvent: (data) => tx.loyaltyEvent.create({ data }),
          },
          { clientId, appointmentId, note }
        );
      });

      if (!result.ok) {
        return NextResponse.json(
          { error: result.error },
          { status: result.status }
        );
      }

      return NextResponse.json({
        success: true,
        client: result.client,
        appointmentUpdated: result.appointmentUpdated,
        message: result.appointmentUpdated
          ? "Procedimento Gratuito aplicado! Valor zerado para R$ 0,00 no Caixa."
          : "Procedimento Gratuito resgatado com sucesso!",
      });
    }

    return NextResponse.json({ error: "Ação desconhecida" }, { status: 400 });
  } catch (error: unknown) {
    console.error("Error in POST /api/admin:", error);
    return NextResponse.json(
      {
        error: "Erro ao processar solicitação administrativa. Tente novamente.",
      },
      { status: 500 }
    );
  }
}
