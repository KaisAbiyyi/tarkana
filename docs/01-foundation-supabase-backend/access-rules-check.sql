-- Read-only: compares a database's access rules with the state of drizzle/0015_access_rules.sql.
-- It is one SELECT and changes nothing. Run it in the Supabase SQL editor before applying the
-- migration, and again afterwards. No rows means the database matches.
--   missing = expected, not found (the migration adds it, except a policy on a table that
--             already has other policies, which the migration leaves alone)
--   extra   = found, not expected (client privileges listed here are revoked by the migration;
--             extra policies, views, functions and tables are not touched by it)
WITH app_tables(name) AS (
	VALUES ('admin_audit_log'), ('analytics_events'), ('categories'), ('challenge_configs'),
		('challenge_duels'), ('challenge_sessions'), ('daily_challenge_attempts'),
		('daily_challenges'), ('duel_participants'), ('identity_aliases'), ('question_rules'),
		('rate_limits'), ('session_answers'), ('session_category_mastery_changes'),
		('session_questions'), ('shared_results'), ('user_category_mastery'), ('users_profile')
),
admin(expr) AS (VALUES ('private.tarkana_is_admin()')),
expected_policies(object, cmd, using_expr, check_expr) AS (
	SELECT v.* FROM admin, LATERAL (VALUES
		('users_profile: profiles own read', 'SELECT',
			'((id = auth.uid()) OR ' || expr || ')', '-'),
		('users_profile: profiles own limited update', 'UPDATE',
			'(id = auth.uid())', '(id = auth.uid())'),
		('categories: categories admin manage', 'ALL', expr, expr),
		('categories: categories authenticated read active', 'SELECT',
			'((is_active = true) OR ' || expr || ')', '-'),
		('question_rules: question rules admin manage', 'ALL', expr, expr),
		('question_rules: question rules authenticated read active', 'SELECT',
			'((is_active = true) OR ' || expr || ')', '-'),
		('challenge_configs: challenge configs admin manage', 'ALL', expr, expr),
		('challenge_configs: challenge configs authenticated read active', 'SELECT',
			'((is_active = true) OR ' || expr || ')', '-'),
		('challenge_sessions: sessions own read', 'SELECT',
			'((user_id = auth.uid()) OR ' || expr || ')', '-'),
		('session_questions: session questions own session read', 'SELECT',
			'(EXISTS ( SELECT 1 FROM challenge_sessions WHERE ((challenge_sessions.id = session_questions.session_id) AND ((challenge_sessions.user_id = auth.uid()) OR ' || expr || '))))', '-'),
		('session_answers: answers own read', 'SELECT',
			'((user_id = auth.uid()) OR ' || expr || ')', '-'),
		('admin_audit_log: admin audit admin read', 'SELECT', expr, '-')
	) AS v
),
expected(kind, object, detail) AS (
	SELECT 'row level security', 'public.' || name, 'enabled' FROM app_tables
	UNION ALL SELECT 'row level security', 'drizzle.__drizzle_migrations', 'enabled'
	UNION ALL SELECT 'policy', object,
		cmd || ' PERMISSIVE {authenticated} using '
			|| regexp_replace(using_expr, '\s|public\.', '', 'g')
			|| ' check ' || regexp_replace(check_expr, '\s|public\.', '', 'g')
		FROM expected_policies
	UNION ALL SELECT 'privilege', 'public.' || name, 'authenticated SELECT'
		FROM app_tables
		WHERE name IN ('users_profile', 'categories', 'question_rules', 'challenge_configs')
	UNION ALL SELECT 'privilege', 'public.users_profile.display_name', 'authenticated UPDATE'
	UNION ALL SELECT 'function', 'private.tarkana_is_admin', 'security definer'
	UNION ALL SELECT 'privilege', 'private.tarkana_is_admin', 'authenticated EXECUTE'
	UNION ALL SELECT 'privilege', 'schema private', 'authenticated USAGE'
),
relations AS (
	SELECT c.oid, n.nspname || '.' || c.relname AS object, c.relkind, c.relacl,
		c.relrowsecurity, c.relforcerowsecurity, c.relowner
	FROM pg_class c
	JOIN pg_namespace n ON n.oid = c.relnamespace
	WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f')
		AND (n.nspname = 'public' OR (n.nspname = 'drizzle' AND c.relname = '__drizzle_migrations'))
),
grants(object, grantee, privilege) AS (
	SELECT r.object, a.grantee, a.privilege_type
	FROM relations r, LATERAL aclexplode(r.relacl) a
	UNION ALL
	SELECT r.object || '.' || att.attname, a.grantee, a.privilege_type
	FROM relations r
	JOIN pg_attribute att ON att.attrelid = r.oid AND NOT att.attisdropped,
		LATERAL aclexplode(att.attacl) a
	UNION ALL
	SELECT 'private.tarkana_is_admin', a.grantee, a.privilege_type
	FROM pg_proc p, LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
	WHERE p.oid = to_regprocedure('private.tarkana_is_admin()')
	UNION ALL
	SELECT 'schema private', a.grantee, a.privilege_type
	FROM pg_namespace n, LATERAL aclexplode(n.nspacl) a
	WHERE n.nspname = 'private'
),
actual(kind, object, detail) AS (
	SELECT 'row level security', object,
		CASE WHEN relrowsecurity THEN 'enabled' ELSE 'disabled' END
			|| CASE WHEN relforcerowsecurity THEN ', forced' ELSE '' END
		FROM relations WHERE relkind IN ('r', 'p')
	UNION ALL SELECT 'view or foreign table', object, 'exists'
		FROM relations WHERE relkind IN ('v', 'm', 'f')
	UNION ALL SELECT 'policy', tablename || ': ' || policyname,
		cmd || ' ' || permissive || ' ' || roles::text || ' using '
			|| regexp_replace(coalesce(qual, '-'), '\s|public\.', '', 'g')
			|| ' check ' || regexp_replace(coalesce(with_check, '-'), '\s|public\.', '', 'g')
		FROM pg_policies WHERE schemaname = 'public'
	UNION ALL SELECT 'privilege', g.object,
		CASE WHEN g.grantee = 0 THEN 'PUBLIC' ELSE r.rolname::text END || ' ' || g.privilege
		FROM grants g
		LEFT JOIN pg_roles r ON r.oid = g.grantee
		WHERE g.grantee = 0 OR r.rolname IN ('anon', 'authenticated')
	UNION ALL SELECT 'function', 'private.tarkana_is_admin',
		CASE WHEN prosecdef THEN 'security definer' ELSE 'security invoker' END
		FROM pg_proc WHERE oid = to_regprocedure('private.tarkana_is_admin()')
	UNION ALL SELECT 'function', 'public.' || p.proname, 'security definer'
		FROM pg_proc p
		WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef
	UNION ALL SELECT 'default privilege', 'new tables in public', r.rolname || ' ' || a.privilege_type
		FROM pg_default_acl d
		CROSS JOIN LATERAL aclexplode(d.defaclacl) a
		JOIN pg_roles r ON r.oid = a.grantee
		WHERE d.defaclobjtype = 'r'
			AND d.defaclnamespace = 'public'::regnamespace
			AND d.defaclrole = (SELECT relowner FROM relations WHERE object = 'public.users_profile')
			AND r.rolname IN ('anon', 'authenticated')
)
SELECT 'missing' AS status, m.* FROM (SELECT * FROM expected EXCEPT SELECT * FROM actual) m
UNION ALL
SELECT 'extra', e.* FROM (SELECT * FROM actual EXCEPT SELECT * FROM expected) e
ORDER BY kind, object, status, detail;
