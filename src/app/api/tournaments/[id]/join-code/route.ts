import { NextResponse, type NextRequest } from "next/server";
import { regenerateJoinCodeForCurrentUser, toErrorResponse } from "@/services/server/api";

/** Owner only: replace the join code (the old one stops working). */
export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: tournamentId } = await params;
    const data = await regenerateJoinCodeForCurrentUser(tournamentId);
    return NextResponse.json(data, { status: 201 });
  } catch (error: unknown) {
    return toErrorResponse(error);
  }
}
