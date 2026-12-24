-- Database access rules, tracked in migrations. Safe to run again where they already exist.
-- The application server connects as the table owner, which row level security does not restrict
-- (FORCE ROW LEVEL SECURITY is deliberately not used). Parts that need the Supabase roles or
-- auth.uid() are skipped on plain PostgreSQL.

-- 1. Row level security on every application table.
ALTER TABLE "public"."admin_audit_log" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."analytics_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."categories" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."challenge_configs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."challenge_duels" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."challenge_sessions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."daily_challenge_attempts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."daily_challenges" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."duel_participants" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."identity_aliases" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."question_rules" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."rate_limits" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."session_answers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."session_category_mastery_changes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."session_questions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."shared_results" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."user_category_mastery" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."users_profile" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "drizzle"."__drizzle_migrations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint

-- 2. Table privileges of the two client roles. service_role (Edge Functions) is not changed.
DO $rules$
BEGIN
	IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('anon', 'authenticated')) < 2 THEN
		RETURN;
	END IF;

	REVOKE ALL ON
		"public"."admin_audit_log",
		"public"."analytics_events",
		"public"."categories",
		"public"."challenge_configs",
		"public"."challenge_duels",
		"public"."challenge_sessions",
		"public"."daily_challenge_attempts",
		"public"."daily_challenges",
		"public"."duel_participants",
		"public"."identity_aliases",
		"public"."question_rules",
		"public"."rate_limits",
		"public"."session_answers",
		"public"."session_category_mastery_changes",
		"public"."session_questions",
		"public"."shared_results",
		"public"."user_category_mastery",
		"public"."users_profile"
	FROM anon, authenticated;

	GRANT SELECT ON
		"public"."users_profile",
		"public"."categories",
		"public"."question_rules",
		"public"."challenge_configs"
	TO authenticated;
	GRANT UPDATE ("display_name") ON "public"."users_profile" TO authenticated;

	-- Tables created later by this role start without client privileges.
	ALTER DEFAULT PRIVILEGES IN SCHEMA "public" REVOKE ALL ON TABLES FROM anon, authenticated;
END
$rules$;--> statement-breakpoint

-- 3. Policies. A table that already has any policy is left as it is, so that rules written by
-- hand are neither replaced nor added to.
DO $rules$
DECLARE
	has_policies text[];
BEGIN
	IF to_regprocedure('auth.uid()') IS NULL
		OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated')
	THEN
		RETURN;
	END IF;

	SELECT coalesce(array_agg(DISTINCT tablename::text), '{}') INTO has_policies
	FROM pg_policies
	WHERE schemaname = 'public';

	CREATE SCHEMA IF NOT EXISTS "private";
	REVOKE ALL ON SCHEMA "private" FROM PUBLIC;

	IF to_regprocedure('private.tarkana_is_admin()') IS NULL THEN
		CREATE FUNCTION "private"."tarkana_is_admin"() RETURNS boolean
		LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
		AS 'select exists (select 1 from public.users_profile where id = auth.uid() and role = ''admin'')';
	END IF;
	REVOKE ALL ON FUNCTION "private"."tarkana_is_admin"() FROM PUBLIC;
	GRANT USAGE ON SCHEMA "private" TO authenticated;
	GRANT EXECUTE ON FUNCTION "private"."tarkana_is_admin"() TO authenticated;

	IF NOT 'users_profile' = ANY (has_policies) THEN
		CREATE POLICY "profiles own read" ON "public"."users_profile" FOR SELECT TO authenticated
			USING (id = auth.uid() OR private.tarkana_is_admin());
		CREATE POLICY "profiles own limited update" ON "public"."users_profile" FOR UPDATE TO authenticated
			USING (id = auth.uid()) WITH CHECK (id = auth.uid());
	END IF;

	IF NOT 'categories' = ANY (has_policies) THEN
		CREATE POLICY "categories admin manage" ON "public"."categories" FOR ALL TO authenticated
			USING (private.tarkana_is_admin()) WITH CHECK (private.tarkana_is_admin());
		CREATE POLICY "categories authenticated read active" ON "public"."categories" FOR SELECT TO authenticated
			USING (is_active = true OR private.tarkana_is_admin());
	END IF;

	IF NOT 'question_rules' = ANY (has_policies) THEN
		CREATE POLICY "question rules admin manage" ON "public"."question_rules" FOR ALL TO authenticated
			USING (private.tarkana_is_admin()) WITH CHECK (private.tarkana_is_admin());
		CREATE POLICY "question rules authenticated read active" ON "public"."question_rules" FOR SELECT TO authenticated
			USING (is_active = true OR private.tarkana_is_admin());
	END IF;

	IF NOT 'challenge_configs' = ANY (has_policies) THEN
		CREATE POLICY "challenge configs admin manage" ON "public"."challenge_configs" FOR ALL TO authenticated
			USING (private.tarkana_is_admin()) WITH CHECK (private.tarkana_is_admin());
		CREATE POLICY "challenge configs authenticated read active" ON "public"."challenge_configs" FOR SELECT TO authenticated
			USING (is_active = true OR private.tarkana_is_admin());
	END IF;

	IF NOT 'challenge_sessions' = ANY (has_policies) THEN
		CREATE POLICY "sessions own read" ON "public"."challenge_sessions" FOR SELECT TO authenticated
			USING (user_id = auth.uid() OR private.tarkana_is_admin());
	END IF;

	IF NOT 'session_questions' = ANY (has_policies) THEN
		CREATE POLICY "session questions own session read" ON "public"."session_questions" FOR SELECT TO authenticated
			USING (EXISTS (
				SELECT 1 FROM public.challenge_sessions
				WHERE challenge_sessions.id = session_questions.session_id
					AND (challenge_sessions.user_id = auth.uid() OR private.tarkana_is_admin())
			));
	END IF;

	IF NOT 'session_answers' = ANY (has_policies) THEN
		CREATE POLICY "answers own read" ON "public"."session_answers" FOR SELECT TO authenticated
			USING (user_id = auth.uid() OR private.tarkana_is_admin());
	END IF;

	IF NOT 'admin_audit_log' = ANY (has_policies) THEN
		CREATE POLICY "admin audit admin read" ON "public"."admin_audit_log" FOR SELECT TO authenticated
			USING (private.tarkana_is_admin());
	END IF;
END
$rules$;
