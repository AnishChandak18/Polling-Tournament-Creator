import Link from "next/link";
import { redirect } from "next/navigation";
import PageShell from "@/components/layout/PageShell";
import PointsChip from "@/components/ui/PointsChip";
import { getAuthContext, getUserPointsChipTotal } from "@/services/server";
import { getCircleSettingsForUser } from "@/services/server/api/circle-admin";
import { publicDisplayName, publicHandleLine } from "@/lib/display-name";
import CircleSettingsClient from "@/components/circle-settings/CircleSettingsClient";

export default async function CircleSettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const { supabaseUser, dbUser } = await getAuthContext();
  if (!supabaseUser) redirect("/login");
  if (!dbUser) redirect("/login?error=database");

  const { id: tournamentId } = await params;
  const [circle, totalPoints] = await Promise.all([
    getCircleSettingsForUser(tournamentId, dbUser.id),
    getUserPointsChipTotal(dbUser.id),
  ]);
  if (!circle) redirect("/tournaments");

  return (
    <PageShell active="circles" maxWidth="max-w-3xl" rightSlot={<PointsChip points={totalPoints} />}>
      <div className="space-y-8 py-6">
        <div>
          <Link
            href={`/tournaments/${circle.id}`}
            className="font-headline text-xs font-bold uppercase tracking-widest text-zinc-500 hover:text-primary"
          >
            ← Back to circle
          </Link>
          <p className="mt-4 font-headline text-[10px] font-bold uppercase tracking-widest text-zinc-500">
            IPL {circle.season} · {circle.isOwner ? "You own this circle" : "Member"}
          </p>
          <h1 className="font-headline text-3xl font-black uppercase italic tracking-tighter">{circle.name}</h1>
        </div>
        <CircleSettingsClient
          circle={{
            id: circle.id,
            name: circle.name,
            isOwner: circle.isOwner,
            joinCode: circle.joinCode,
          }}
          currentUserId={dbUser.id}
          members={circle.members.map((m) => ({
            userId: m.userId,
            displayName: publicDisplayName(m.user),
            handle: publicHandleLine(m.user),
            score: m.score,
            isOwner: m.userId === circle.ownerId,
          }))}
        />
      </div>
    </PageShell>
  );
}
