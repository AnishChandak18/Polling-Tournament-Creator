import { cookies } from "next/headers";
import type { User as SupabaseUser } from "@supabase/supabase-js";
import type { User as DbUser } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { LOCAL_DEV_USER_COOKIE } from "@/lib/local-dev";

/**
 * Shapes a seeded DB user like the Supabase user object the pages expect
 * (they read id, email and user_metadata only).
 */
function toSupabaseLikeUser(user: DbUser): SupabaseUser {
  return {
    id: user.supabaseId,
    email: user.email,
    aud: "authenticated",
    app_metadata: { provider: "local-dev" },
    user_metadata: { full_name: user.name, avatar_url: user.avatarUrl },
    created_at: user.createdAt.toISOString(),
  } as SupabaseUser;
}

/** The seeded user picked on /login, or nulls when none is picked. Call only in local dev mode. */
export async function getLocalDevAuthContext(): Promise<{
  supabaseUser: SupabaseUser | null;
  dbUser: DbUser | null;
}> {
  const cookieStore = await cookies();
  const userId = cookieStore.get(LOCAL_DEV_USER_COOKIE)?.value;
  if (!userId) return { supabaseUser: null, dbUser: null };

  const dbUser = await prisma.user.findUnique({ where: { id: userId } });
  if (!dbUser) return { supabaseUser: null, dbUser: null };
  return { supabaseUser: toSupabaseLikeUser(dbUser), dbUser };
}
