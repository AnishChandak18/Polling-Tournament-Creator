import { prisma } from "@/lib/prisma";
import { getCurrentUserOrThrow } from "@/lib/currentUser";
import { HttpError } from "@/services/server/api/errors";

type SubscriptionInput = { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };

const isText = (v: unknown, max: number): v is string => typeof v === "string" && v.length > 0 && v.length <= max;

/** Saves this browser's push subscription for the signed-in player (moving it if it was someone else's). */
export async function savePushSubscriptionForCurrentUser(input: SubscriptionInput | undefined) {
  const user = await getCurrentUserOrThrow();
  const endpoint = input?.endpoint;
  const p256dh = input?.keys?.p256dh;
  const auth = input?.keys?.auth;
  if (!isText(endpoint, 2048) || !isText(p256dh, 256) || !isText(auth, 256)) {
    throw new HttpError("A push subscription with endpoint and keys is required", 400);
  }
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new HttpError("Invalid push endpoint", 400);
  }
  if (url.protocol !== "https:") throw new HttpError("Invalid push endpoint", 400);

  await prisma.pushSubscription.upsert({
    where: { endpoint },
    create: { userId: user.id, endpoint, p256dh, auth },
    update: { userId: user.id, p256dh, auth },
  });
  return { subscribed: true };
}

export async function deletePushSubscriptionForCurrentUser(endpoint: unknown) {
  const user = await getCurrentUserOrThrow();
  if (!isText(endpoint, 2048)) throw new HttpError("endpoint is required", 400);
  await prisma.pushSubscription.deleteMany({ where: { endpoint, userId: user.id } });
  return { subscribed: false };
}
