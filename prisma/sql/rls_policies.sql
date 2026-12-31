-- Enable RLS on all app tables exposed via PostgREST.
ALTER TABLE public."User" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Tournament" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."TournamentMember" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Match" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Vote" ENABLE ROW LEVEL SECURITY;
-- Push subscriptions: no policies on purpose. Only the app (Prisma) reads them; the
-- public API can't see anyone's endpoints or keys.
ALTER TABLE public."PushSubscription" ENABLE ROW LEVEL SECURITY;

-- Helpers for the policies below. Policies on Tournament and TournamentMember can't
-- query each other directly (Postgres reports "infinite recursion detected in policy"),
-- so membership is checked by these SECURITY DEFINER functions, which read the tables
-- without applying RLS. They live in a schema the Supabase API doesn't expose, and only
-- answer questions about the signed-in user.
CREATE SCHEMA IF NOT EXISTS app_private;
REVOKE ALL ON SCHEMA app_private FROM PUBLIC;
GRANT USAGE ON SCHEMA app_private TO authenticated;

CREATE OR REPLACE FUNCTION app_private.current_app_user_id()
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT u.id FROM public."User" u WHERE u."supabaseId" = auth.uid()::text
$$;

CREATE OR REPLACE FUNCTION app_private.owns_circle(circle_id text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public."Tournament" t
    WHERE t.id = circle_id AND t."ownerId" = app_private.current_app_user_id()
  )
$$;

CREATE OR REPLACE FUNCTION app_private.in_circle(circle_id text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT app_private.owns_circle(circle_id) OR EXISTS (
    SELECT 1 FROM public."TournamentMember" tm
    WHERE tm."tournamentId" = circle_id AND tm."userId" = app_private.current_app_user_id()
  )
$$;

REVOKE ALL ON FUNCTION app_private.current_app_user_id(), app_private.owns_circle(text), app_private.in_circle(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.current_app_user_id(), app_private.owns_circle(text), app_private.in_circle(text) TO authenticated;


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
USING (app_private.in_circle(id));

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
  "userId" = app_private.current_app_user_id()
  OR app_private.owns_circle("tournamentId")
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
-- You can always read your own picks. Other members' picks in your circles become
-- readable only once that match's voting has locked (30 minutes before kickoff), so the
-- pick split (and who the underdog is) can't be seen while people are still picking.
DROP POLICY IF EXISTS vote_select_member_or_owner ON public."Vote";
DROP POLICY IF EXISTS vote_select_own_or_locked ON public."Vote";
CREATE POLICY vote_select_own_or_locked
ON public."Vote"
FOR SELECT
TO authenticated
USING (
  "userId" = app_private.current_app_user_id()
  OR (
    app_private.in_circle("tournamentId")
    AND EXISTS (
      SELECT 1
      FROM public."Match" m
      WHERE m.id = "Vote"."matchId"
        AND (m.status <> 'UPCOMING' OR m."matchDate" - interval '30 minutes' <= now())
    )
  )
);

-- No insert/update/delete policies: picks are written only by the server (Prisma), which
-- enforces the voting lock and the one-double-a-week rule. (An insert policy here would
-- let a member add a pick straight through the public API after voting has closed.)
DROP POLICY IF EXISTS vote_insert_self_member ON public."Vote";
