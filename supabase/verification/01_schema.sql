-- Approval required. Metadata only, no workout values or account identifiers.
BEGIN TRANSACTION READ ONLY;
SELECT current_setting('server_version') AS server_version;
SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity,
       pg_size_pretty(pg_total_relation_size(c.oid)) AS total_size
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relkind IN ('r','p') ORDER BY 1;

SELECT table_name, column_name, data_type, is_nullable, is_generated,
       generation_expression, numeric_precision, numeric_scale
FROM information_schema.columns WHERE table_schema='public'
ORDER BY table_name,ordinal_position;

SELECT conrelid::regclass AS relation, conname, convalidated, pg_get_constraintdef(oid)
FROM pg_constraint WHERE connamespace='public'::regnamespace ORDER BY 1,2;
SELECT tablename,indexname,indexdef FROM pg_indexes WHERE schemaname='public' ORDER BY 1,2;
SELECT t.tgrelid::regclass AS relation, t.tgenabled, pg_get_triggerdef(t.oid)
FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
WHERE c.relnamespace='public'::regnamespace AND NOT t.tgisinternal ORDER BY 1;
SELECT tablename,policyname,roles,cmd,qual,with_check FROM pg_policies
WHERE schemaname='public' ORDER BY 1,2;
SELECT table_name,grantee,privilege_type FROM information_schema.table_privileges
WHERE table_schema='public' AND grantee IN ('anon','authenticated','PUBLIC') ORDER BY 1,2,3;
-- Do not export routine bodies or non-path settings. Review trusted definitions privately.
SELECT p.oid::regprocedure AS signature, pg_get_function_result(p.oid) AS result,
       pg_get_userbyid(p.proowner) AS owner_name,p.prosecdef,
       EXISTS (SELECT 1 FROM unnest(p.proconfig) setting
               WHERE setting IN ('search_path=""','search_path=')) AS empty_path,
       has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,
       has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE (n.nspname='public' AND starts_with(p.proname,'ironlog_')) OR n.nspname='ironlog_private'
ORDER BY 1;
SELECT r.rolname, n.nspname,has_schema_privilege(r.oid,n.oid,'USAGE') AS can_use,
       has_schema_privilege(r.oid,n.oid,'CREATE') AS can_create
FROM pg_roles r CROSS JOIN pg_namespace n
WHERE r.rolname IN ('anon','authenticated','ironlog_writer')
AND n.nspname IN ('public','ironlog_private','auth') ORDER BY 1,2;
SELECT r.rolname,c.relname,has_table_privilege(r.oid,c.oid,'SELECT') AS can_read,
       has_table_privilege(r.oid,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES') AS table_write,
       has_any_column_privilege(r.oid,c.oid,'INSERT,UPDATE,REFERENCES') AS column_write
FROM pg_roles r CROSS JOIN pg_class c JOIN pg_namespace n ON c.relnamespace=n.oid
WHERE r.rolname IN ('anon','authenticated','ironlog_writer') AND c.relkind='r'
 AND n.nspname IN ('public','ironlog_private')
 AND c.relname IN ('workouts','workout_exercises','workout_sets','exercise_tracking_preferences',
                   'receipts','workout_rotations','workout_rotation_steps') ORDER BY 1,2;
SELECT indexrelid::regclass,indisvalid,indisready,indislive FROM pg_index
WHERE indrelid IN (SELECT oid FROM pg_class WHERE relnamespace='public'::regnamespace)
AND NOT (indisvalid AND indisready AND indislive);
SELECT rolname,rolcanlogin,rolsuper,rolbypassrls,rolinherit,rolcreaterole,rolcreatedb
FROM pg_roles WHERE rolname='ironlog_writer';
COMMIT;
