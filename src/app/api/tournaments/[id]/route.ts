import { NextResponse, type NextRequest } from "next/server";
import {
  deleteCircleForCurrentUser,
  getTournamentForCurrentUserById,
  toErrorResponse,
  transferOwnershipForCurrentUser,
} from "@/services/server/api";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: tournamentId } = await params;
    const data = await getTournamentForCurrentUserById(tournamentId);
    return NextResponse.json(data);
  } catch (error: unknown) {
    return toErrorResponse(error);
  }
}


/** Owner only: hand the circle to another member. Body: { ownerId }. */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: tournamentId } = await params;
    const body = await request.json().catch(() => ({}));
    const data = await transferOwnershipForCurrentUser(tournamentId, body?.ownerId);
    return NextResponse.json(data);
  } catch (error: unknown) {
    return toErrorResponse(error);
  }
}

/** Owner only: delete the circle. Body: { confirmName } (the circle's name). */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: tournamentId } = await params;
    const body = await request.json().catch(() => ({}));
    const data = await deleteCircleForCurrentUser(tournamentId, body?.confirmName);
    return NextResponse.json(data);
  } catch (error: unknown) {
    return toErrorResponse(error);
  }
}
