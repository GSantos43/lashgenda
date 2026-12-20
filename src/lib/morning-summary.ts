import crypto from "node:crypto";
import { getBrazilNowParts } from "./appointment-edit";
import { getFirstName } from "./whatsapp-message";

export const DEFAULT_PROFESSIONAL_FIRST_NAME = "Isabele";
export const MORNING_SUMMARY_SUBTITLE = "Toque para ver mais";

export interface MorningSummaryPushPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
}

export interface MorningSummaryDeps<TPushResult = unknown> {
  getProfessionalName: () => Promise<string | null | undefined>;
  countActiveAppointmentsForDate: (date: string) => Promise<number>;
  sendPush: (payload: MorningSummaryPushPayload) => Promise<TPushResult>;
}

export interface MorningSummaryExecutionResult<TPushResult = unknown> {
  date: string;
  appointmentsCount: number;
  notification: MorningSummaryPushPayload;
  push: TPushResult;
}

export function resolveMorningGreetingName(
  professionalName?: string | null
): string {
  const firstName = getFirstName(professionalName || "");
  return firstName || DEFAULT_PROFESSIONAL_FIRST_NAME;
}

export function buildMorningSummaryPush(params: {
  date: string;
  appointmentsCount: number;
  professionalName?: string | null;
}): MorningSummaryPushPayload {
  const firstName = resolveMorningGreetingName(params.professionalName);
  const count = Math.max(0, Math.floor(params.appointmentsCount || 0));

  const title =
    count === 0
      ? `Bom dia, ${firstName}! Hoje você não tem atendimentos.`
      : count === 1
      ? `Bom dia, ${firstName}! Hoje você tem 1 atendimento.`
      : `Bom dia, ${firstName}! Hoje você tem ${count} atendimentos.`;

  return {
    title,
    body: MORNING_SUMMARY_SUBTITLE,
    url: `/admin?date=${params.date}`,
    tag: `morning-summary-${params.date}`,
  };
}

function safeCompareSecret(a: string, b: string): boolean {
  const hashA = crypto.createHash("sha256").update(a).digest();
  const hashB = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function verifyCronAuthorization(
  authorizationHeader: string | null,
  expectedSecret: string | undefined
): { ok: true } | { ok: false; status: number; error: string } {
  const secret = expectedSecret?.trim();
  if (!secret) {
    return {
      ok: false,
      status: 503,
      error: "CRON_SECRET não configurado no servidor.",
    };
  }

  const header = authorizationHeader?.trim() || "";
  if (!header.startsWith("Bearer ")) {
    return { ok: false, status: 401, error: "Não autorizado." };
  }

  const token = header.slice("Bearer ".length).trim();
  if (!token || !safeCompareSecret(token, secret)) {
    return { ok: false, status: 401, error: "Não autorizado." };
  }

  return { ok: true };
}

export async function executeMorningSummary<TPushResult>(
  deps: MorningSummaryDeps<TPushResult>,
  now: Date = new Date()
): Promise<MorningSummaryExecutionResult<TPushResult>> {
  const { date } = getBrazilNowParts(now);
  const [professionalName, appointmentsCount] = await Promise.all([
    deps.getProfessionalName(),
    deps.countActiveAppointmentsForDate(date),
  ]);

  const notification = buildMorningSummaryPush({
    date,
    appointmentsCount,
    professionalName,
  });

  const push = await deps.sendPush(notification);

  return {
    date,
    appointmentsCount,
    notification,
    push,
  };
}
