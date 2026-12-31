import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { LOCAL_DEV_USER_COOKIE, isLocalDevMode } from "@/lib/local-dev";

/**
 * Local dev mode only: "sign in as" a seeded user (POST { userId }) or sign out (DELETE).
 * Outside local dev mode this route does not exist (404).
 */

function notFound() {
  return NextResponse.json({ error: "Not found" }, { status: 404 });
}

export async function POST(request: Request) {
  if (!isLocalDevMode()) return notFound();

  const body = await request.json().catch(() => ({}));
  const userId = typeof body?.userId === "string" ? body.userId : "";
  const user = userId
    ? await prisma.user.findUnique({ where: { id: userId }, select: { id: true } })
    : null;
  if (!user) {
    return NextResponse.json({ error: "Unknown user. Run npm run db:local:reset to reseed." }, { status: 400 });
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set(LOCAL_DEV_USER_COOKIE, user.id, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return response;
}

export async function DELETE() {
  if (!isLocalDevMode()) return notFound();

  const response = NextResponse.json({ ok: true });
  response.cookies.set(LOCAL_DEV_USER_COOKIE, "", { path: "/", maxAge: 0 });
  return response;
}
