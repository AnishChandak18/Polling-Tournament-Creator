-- Enable RLS on all app tables exposed via PostgREST.
ALTER TABLE public."User" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Tournament" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."TournamentMember" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Match" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Vote" ENABLE ROW LEVEL SECURITY;

-- USER
DROP POLICY IF EXISTS user_select_self ON public."User";
CREATE POLICY user_select_self
ON public."User"
FOR SELECT
TO authenticated
USING ("supabaseId" = auth.uid()::text);

DROP POLICY IF EXISTS user_update_self ON public."User";
CREATE POLICY user_update_self
ON public."User"
FOR UPDATE
TO authenticated
USING ("supabaseId" = auth.uid()::text)
WITH CHECK ("supabaseId" = auth.uid()::text);

-- TOURNAMENT
DROP POLICY IF EXISTS tournament_select_member_or_owner ON public."Tournament";
CREATE POLICY tournament_select_member_or_owner
ON public."Tournament"
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public."User" u
    WHERE u.id = "Tournament"."ownerId"
      AND u."supabaseId" = auth.uid()::text
  )
  OR EXISTS (
    SELECT 1
    FROM public."TournamentMember" tm
    JOIN public."User" u ON u.id = tm."userId"
    WHERE tm."tournamentId" = "Tournament".id
      AND u."supabaseId" = auth.uid()::text
  )
);

DROP POLICY IF EXISTS tournament_insert_owner ON public."Tournament";
CREATE POLICY tournament_insert_owner
ON public."Tournament"
FOR INSERT
TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1
    FROM public."User" u
    WHERE u.id = "Tournament"."ownerId"
      AND u."supabaseId" = auth.uid()::text
  )
);

DROP POLICY IF EXISTS tournament_update_owner ON public."Tournament";
CREATE POLICY tournament_update_owner
ON public."Tournament"
FOR UPDATE
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public."User" u
    WHERE u.id = "Tournament"."ownerId"
      AND u."supabaseId" = auth.uid()::text
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1
    FROM public."User" u
    WHERE u.id = "Tournament"."ownerId"
      AND u."supabaseId" = auth.uid()::text
  )
);

DROP POLICY IF EXISTS tournament_delete_owner ON public."Tournament";
CREATE POLICY tournament_delete_owner
ON public."Tournament"
FOR DELETE
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public."User" u
    WHERE u.id = "Tournament"."ownerId"
      AND u."supabaseId" = auth.uid()::text
  )
);

-- TOURNAMENT MEMBER
DROP POLICY IF EXISTS member_select_self_or_owner ON public."TournamentMember";
CREATE POLICY member_select_self_or_owner
ON public."TournamentMember"
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public."User" u
    WHERE u.id = "TournamentMember"."userId"
      AND u."supabaseId" = auth.uid()::text
  )
  OR EXISTS (
    SELECT 1
    FROM public."Tournament" t
    JOIN public."User" u ON u.id = t."ownerId"
    WHERE t.id = "TournamentMember"."tournamentId"
      AND u."supabaseId" = auth.uid()::text
  )
);

-- MATCH: fixtures are shared by every circle and are not private.
DROP POLICY IF EXISTS match_select_member_or_owner ON public."Match";
DROP POLICY IF EXISTS match_update_owner ON public."Match";
DROP POLICY IF EXISTS match_select_authenticated ON public."Match";
CREATE POLICY match_select_authenticated
ON public."Match"
FOR SELECT
TO authenticated
USING (true);
-- No insert/update/delete policies: only the server (Prisma) writes matches.

-- VOTE: a pick belongs to a circle (Vote."tournamentId").
DROP POLICY IF EXISTS vote_select_member_or_owner ON public."Vote";
CREATE POLICY vote_select_member_or_owner
ON public."Vote"
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public."Tournament" t
    JOIN public."User" u ON u.id = t."ownerId"
    WHERE t.id = "Vote"."tournamentId"
      AND u."supabaseId" = auth.uid()::text
  )
  OR EXISTS (
    SELECT 1
    FROM public."TournamentMember" tm
    JOIN public."User" u ON u.id = tm."userId"
    WHERE tm."tournamentId" = "Vote"."tournamentId"
      AND u."supabaseId" = auth.uid()::text
  )
);

DROP POLICY IF EXISTS vote_insert_self_member ON public."Vote";
CREATE POLICY vote_insert_self_member
ON public."Vote"
FOR INSERT
TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1
    FROM public."User" me
    WHERE me.id = "Vote"."userId"
      AND me."supabaseId" = auth.uid()::text
  )
  AND EXISTS (
    SELECT 1
    FROM public."TournamentMember" tm
    JOIN public."User" u ON u.id = tm."userId"
    WHERE tm."tournamentId" = "Vote"."tournamentId"
      AND u."supabaseId" = auth.uid()::text
  )
);
