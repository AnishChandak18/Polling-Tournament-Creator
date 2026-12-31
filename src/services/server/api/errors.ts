import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import {
  DATABASE_UNAVAILABLE_MESSAGE,
  DatabaseUnavailableError,
  isPrismaDbUnavailableError,
} from "@/lib/prisma-errors";

export class HttpError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}

/**
 * Maps a thrown error to a JSON response. Only messages we wrote on purpose
 * (HttpError, auth, DB-unavailable) reach the client; anything else is logged
 * server-side and returned as a generic 500 so Prisma/SQL details never leak.
 */
export function toErrorResponse(error: unknown) {
  if (error instanceof HttpError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }

  if (error instanceof Error && error.message === "Unauthorized") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (error instanceof DatabaseUnavailableError || isPrismaDbUnavailableError(error)) {
    return NextResponse.json({ error: DATABASE_UNAVAILABLE_MESSAGE }, { status: 503 });
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    // Unique-constraint race (e.g. double-submitted join). The row already exists.
    return NextResponse.json({ error: "That already exists" }, { status: 409 });
  }

  console.error("[api] unhandled error", error);
  return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
}
