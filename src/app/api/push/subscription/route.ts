import { NextResponse } from "next/server";
import { toErrorResponse } from "@/services/server/api";
import {
  deletePushSubscriptionForCurrentUser,
  savePushSubscriptionForCurrentUser,
} from "@/services/server/api/push";

/** Body: the browser's PushSubscription (as from subscription.toJSON()). */
export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    return NextResponse.json(await savePushSubscriptionForCurrentUser(body), { status: 201 });
  } catch (error: unknown) {
    return toErrorResponse(error);
  }
}

/** Body: { endpoint }. */
export async function DELETE(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    return NextResponse.json(await deletePushSubscriptionForCurrentUser(body?.endpoint));
  } catch (error: unknown) {
    return toErrorResponse(error);
  }
}
