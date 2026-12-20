import { Suspense } from "react";
import LoginClient from "./LoginClient";
import LocalDevLogin from "@/components/dev/LocalDevLogin";
import { isLocalDevMode } from "@/lib/local-dev";
import { prisma } from "@/lib/prisma";
import { getAuthContext } from "@/services/server";

async function LocalDevLoginPage() {
  const [users, { dbUser }] = await Promise.all([
    prisma.user.findMany({
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        name: true,
        username: true,
        onboardingCompletedAt: true,
        memberships: { select: { tournament: { select: { name: true, ownerId: true } } } },
      },
    }),
    getAuthContext(),
  ]);

  const options = users.map((u) => {
    const circles = u.memberships.map(
      (m) => `${m.tournament.name}${m.tournament.ownerId === u.id ? " (owner)" : ""}`
    );
    const parts = [
      u.username ? `@${u.username}` : "no username",
      circles.length ? circles.join(", ") : "no circles",
    ];
    if (!u.onboardingCompletedAt) parts.push("not onboarded");
    return {
      id: u.id,
      label: u.name?.trim() || (u.username ? `@${u.username}` : "Unnamed player"),
      detail: parts.join(" · "),
    };
  });

  return (
    <Suspense>
      <LocalDevLogin users={options} currentUserId={dbUser?.id ?? null} />
    </Suspense>
  );
}

export default function LoginPage() {
  if (isLocalDevMode()) return <LocalDevLoginPage />;

  return (
    <Suspense>
      <LoginClient />
    </Suspense>
  );
}
