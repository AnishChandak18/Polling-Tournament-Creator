import { NextResponse, type NextRequest } from "next/server";
import {
  leaveCircleForCurrentUser,
  removeMemberForCurrentUser,
  toErrorResponse,
} from "@/services/server/api";

/** `/members/me` leaves the circle; any other user id is removed by the owner. */
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string; userId: string }> }
) {
  try {
    const { id: tournamentId, userId } = await params;
    const data =
      userId === "me"
        ? await leaveCircleForCurrentUser(tournamentId)
        : await removeMemberForCurrentUser(tournamentId, userId);
    return NextResponse.json(data);
  } catch (error: unknown) {
    return toErrorResponse(error);
  }
}
