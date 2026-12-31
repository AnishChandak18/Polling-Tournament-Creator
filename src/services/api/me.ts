import { apiRequest } from "@/services/api/client";

export async function patchMe(payload: {
  username?: string | null;
  name?: string | null;
  onboardingComplete?: boolean;
}) {
  return apiRequest<{ ok: boolean }>("/api/me", {
    method: "PATCH",
    body: payload,
  });
}

export async function savePushSubscription(subscription: PushSubscriptionJSON) {
  return apiRequest<{ subscribed: boolean }>("/api/push/subscription", { method: "POST", body: subscription });
}

export async function deletePushSubscription(endpoint: string) {
  return apiRequest<{ subscribed: boolean }>("/api/push/subscription", { method: "DELETE", body: { endpoint } });
}
