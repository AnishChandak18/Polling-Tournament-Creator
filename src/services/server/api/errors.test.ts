import { describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import { HttpError, toErrorResponse } from "@/services/server/api/errors";
import { DatabaseUnavailableError } from "@/lib/prisma-errors";

async function read(res: Response) {
  return { status: res.status, body: await res.json() };
}

describe("toErrorResponse", () => {
  it("passes HttpError messages through", async () => {
    expect(await read(toErrorResponse(new HttpError("Match not found", 404)))).toEqual({
      status: 404,
      body: { error: "Match not found" },
    });
  });

  it("maps Unauthorized to 401", async () => {
    expect((await read(toErrorResponse(new Error("Unauthorized")))).status).toBe(401);
  });

  it("hides unexpected error details behind a generic 500", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await read(
      toErrorResponse(new Error('Invalid `prisma.vote.upsert()` invocation: relation "Vote" does not exist'))
    );
    expect(res).toEqual({ status: 500, body: { error: "Something went wrong" } });
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it("no longer turns any 'unique' message into 'already voted'", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await read(toErrorResponse(new Error("unique something")));
    expect(res.body.error).not.toMatch(/already voted/i);
    spy.mockRestore();
  });

  it("maps a Prisma unique-constraint error to 409", async () => {
    const err = new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
      code: "P2002",
      clientVersion: "test",
    });
    expect((await read(toErrorResponse(err))).status).toBe(409);
  });

  it("maps database-unavailable to 503", async () => {
    expect((await read(toErrorResponse(new DatabaseUnavailableError()))).status).toBe(503);
  });
});
