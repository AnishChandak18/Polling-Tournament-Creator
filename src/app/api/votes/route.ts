import { NextResponse } from "next/server";
import { createVoteForCurrentUser, toErrorResponse } from "@/services/server/api";

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const data = await createVoteForCurrentUser({
      tournamentId: body?.tournamentId as string | undefined,
      matchId: body?.matchId as string | undefined,
      teamVoted: body?.teamVoted as string | undefined,
      doubled: body?.doubled as boolean | undefined,
    });
    return NextResponse.json(data, { status: 201 });
  } catch (error: unknown) {
    return toErrorResponse(error);
  }
}

