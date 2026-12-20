import { sendNotification, setVapidDetails } from "web-push";
import { prisma } from "@/lib/prisma";

export type PushMessage = {
  title: string;
  body: string;
  url?: string;
  tag?: string;
};

export type PushDeliverySummary = {
  configured: boolean;
  total: number;
  sent: number;
  failed: number;
  removed: number;
};

function configureWebPush() {
  const publicKey =
    process.env.VAPID_PUBLIC_KEY || process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || "mailto:contato@example.com";

  if (!publicKey || !privateKey) return false;

  try {
    setVapidDetails(subject, publicKey, privateKey);
    return true;
  } catch (error) {
    console.error("Configuração VAPID inválida para Web Push:", error);
    return false;
  }
}

/**
 * Delivers a notification to every device that enabled it in the admin panel.
 * A broken or expired subscription never prevents an appointment from being saved.
 */
export async function sendAdminPush(
  message: PushMessage
): Promise<PushDeliverySummary> {
  if (!configureWebPush()) {
    console.warn("Web Push não configurado: defina as chaves VAPID no ambiente.");
    return { configured: false, total: 0, sent: 0, failed: 0, removed: 0 };
  }

  let subscriptions: Array<{
    endpoint: string;
    p256dh: string;
    auth: string;
  }>;
  try {
    subscriptions = await prisma.pushSubscription.findMany();
  } catch (error) {
    console.error("Falha ao buscar inscrições de Web Push:", error);
    return { configured: true, total: 0, sent: 0, failed: 0, removed: 0 };
  }

  const payload = JSON.stringify(message);
  let sent = 0;
  let failed = 0;
  let removed = 0;

  await Promise.all(
    subscriptions.map(async (subscription) => {
      try {
        await sendNotification(
          {
            endpoint: subscription.endpoint,
            keys: { p256dh: subscription.p256dh, auth: subscription.auth },
          },
          payload,
          { TTL: 60 * 60 }
        );
        sent += 1;
      } catch (error: unknown) {
        const statusCode = (error as { statusCode?: number })?.statusCode;
        // The browser tells us when an endpoint is no longer valid.
        if (statusCode === 404 || statusCode === 410) {
          await prisma.pushSubscription
            .delete({ where: { endpoint: subscription.endpoint } })
            .catch(() => undefined);
          removed += 1;
          return;
        }
        failed += 1;
        console.error("Falha ao enviar Web Push:", error);
      }
    })
  );

  return {
    configured: true,
    total: subscriptions.length,
    sent,
    failed,
    removed,
  };
}
