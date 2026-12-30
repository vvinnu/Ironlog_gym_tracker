-- After separate approval, repeat 01 and 02 before accepting writes.
BEGIN TRANSACTION READ ONLY;
SELECT count(*) AS historical_metadata_fabricated FROM public.workouts
WHERE session_revision=0 AND (started_at IS NOT NULL OR source_plan_id IS NOT NULL
    OR rotation_id IS NOT NULL OR last_request_id IS NOT NULL OR rotation_result IS NOT NULL);
SELECT count(*) AS unexpected_conversions FROM public.workout_exercises c
JOIN public.workouts w ON w.id=c.workout_id
WHERE w.session_revision=0 AND c.tracking_mode <> 'standard';
SELECT count(*) AS inconsistent_sets FROM public.workout_sets s
JOIN public.workout_exercises c ON c.id=s.workout_exercise_id
WHERE s.tracking_mode <> c.tracking_mode OR s.weight_unit <> c.weight_unit OR s.user_id <> c.user_id
 OR s.left_weight_kg IS DISTINCT FROM round(s.left_weight * (CASE WHEN s.weight_unit='lbs' THEN 0.45359237 ELSE 1 END),12)
 OR s.right_weight_kg IS DISTINCT FROM round(s.right_weight * (CASE WHEN s.weight_unit='lbs' THEN 0.45359237 ELSE 1 END),12);
SELECT count(*) AS set_card_relationships FROM pg_constraint WHERE contype='f'
 AND conrelid='public.workout_sets'::regclass AND confrelid='public.workout_exercises'::regclass;
SELECT count(*) AS insecure_tables FROM pg_class WHERE relnamespace='public'::regnamespace
 AND relname IN ('workouts','workout_exercises','workout_sets','exercise_tracking_preferences',
 'workout_rotations','workout_rotation_steps') AND NOT relrowsecurity;
SELECT p.proname,p.prosecdef,has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,
 has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute
FROM pg_proc p WHERE p.pronamespace='public'::regnamespace
 AND p.proname IN ('ironlog_save_session','ironlog_save_session_v2');

-- All exception result sets below must be empty. Also repeat 01 and 02.
WITH required(rel) AS (VALUES ('public.workouts'),('public.workout_exercises'),
 ('public.workout_sets'),('public.exercise_tracking_preferences'),('ironlog_private.receipts'))
SELECT rel FROM required LEFT JOIN pg_class c ON c.oid=to_regclass(rel)
WHERE c.oid IS NULL OR NOT c.relrowsecurity OR pg_get_userbyid(c.relowner)='ironlog_writer';

WITH required(rel,object_name) AS (VALUES
 ('workouts','session_rotation_shape'),('workout_exercises','card_measurement_key'),
 ('workout_sets','set_card_measurement'),('workout_sets','set_mode_shape'),
 ('workout_sets','set_has_measurement'),('workouts','workouts_completion_consistency'))
SELECT * FROM required r WHERE NOT EXISTS (SELECT 1 FROM pg_constraint k
 WHERE k.conrelid=to_regclass('public.'||r.rel) AND k.conname=r.object_name AND k.convalidated
 AND (r.object_name<>'set_card_measurement' OR (k.condeferrable AND k.condeferred)));

WITH required(rel,t) AS (VALUES ('workout_rotations','ironlog_rotation_revision'),
 ('workout_rotation_steps','version_rotation_steps'),('workouts','guard_completed_workouts'),
 ('workout_sets','lock_set_parent'),('workout_exercises','lock_exercise_parent'),
 ('workout_exercises','guard_workout_exercises'),('workout_sets','guard_workout_sets'),
 ('workout_exercises','workout_exercise_snapshot'),('workout_exercises','workout_exercise_access'))
SELECT * FROM required r WHERE NOT EXISTS (SELECT 1 FROM pg_trigger g
 WHERE g.tgrelid=to_regclass('public.'||r.rel) AND g.tgname=r.t AND g.tgenabled IN ('O','A'));

WITH required(sig,ret) AS (VALUES
 ('public.ironlog_save_session(uuid,text,date,text,jsonb,boolean)','uuid'),
 ('public.ironlog_save_session_v2(jsonb,uuid,text,date,text,jsonb,boolean)','jsonb'))
SELECT sig FROM required LEFT JOIN pg_proc p ON p.oid=to_regprocedure(sig)
WHERE p.oid IS NULL OR pg_get_function_result(p.oid)<>ret OR NOT p.prosecdef
 OR pg_get_userbyid(p.proowner)<>'ironlog_writer'
 OR NOT EXISTS (SELECT 1 FROM unnest(p.proconfig) s WHERE s IN ('search_path=""','search_path='))
 OR has_function_privilege('anon',p.oid,'EXECUTE')
 OR NOT has_function_privilege('authenticated',p.oid,'EXECUTE');

SELECT r.rolname,c.oid::regclass FROM pg_roles r CROSS JOIN pg_class c
WHERE r.rolname IN ('anon','authenticated') AND c.oid IN
 ('public.workouts'::regclass,'public.workout_exercises'::regclass,'public.workout_sets'::regclass,
 'public.exercise_tracking_preferences'::regclass,'ironlog_private.receipts'::regclass)
AND (has_table_privilege(r.oid,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES')
 OR has_any_column_privilege(r.oid,c.oid,'INSERT,UPDATE,REFERENCES'));

SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') AND
 (pg_has_role(oid,'ironlog_writer','MEMBER') OR has_schema_privilege(oid,'ironlog_private','USAGE,CREATE')
 OR has_schema_privilege(oid,'public','CREATE')
 OR has_function_privilege(oid,'ironlog_private.save_session(boolean,jsonb,uuid,text,date,text,jsonb,boolean)','EXECUTE'));
SELECT rolname FROM pg_roles WHERE rolname='ironlog_writer' AND
 (rolcanlogin OR rolsuper OR rolbypassrls OR rolinherit OR rolcreaterole OR rolcreatedb
 OR has_schema_privilege(oid,'public','CREATE') OR has_schema_privilege(oid,'ironlog_private','CREATE'));
SELECT indexrelid::regclass FROM pg_index WHERE indrelid IN
 ('public.workouts'::regclass,'public.workout_exercises'::regclass,'public.workout_sets'::regclass,
 'public.exercise_tracking_preferences'::regclass,'ironlog_private.receipts'::regclass)
 AND NOT (indisvalid AND indisready AND indislive);

-- Verify exact identities including stale overloads and unexpected grantees.
SELECT p.oid::regprocedure,pg_get_userbyid(p.proowner) AS owner_name
FROM pg_proc p WHERE p.pronamespace='public'::regnamespace
AND p.proname IN ('ironlog_save_session','ironlog_save_session_v2')
AND p.oid NOT IN ('public.ironlog_save_session(uuid,text,date,text,jsonb,boolean)'::regprocedure,
 'public.ironlog_save_session_v2(jsonb,uuid,text,date,text,jsonb,boolean)'::regprocedure);
SELECT p.oid::regprocedure,acl.grantee FROM pg_proc p
CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl
WHERE p.pronamespace='public'::regnamespace AND p.proname IN ('ironlog_save_session','ironlog_save_session_v2')
AND acl.privilege_type='EXECUTE'
AND (acl.grantee NOT IN ('authenticated'::regrole,'ironlog_writer'::regrole,'service_role'::regrole)
 OR (acl.grantee='authenticated'::regrole AND acl.is_grantable));
SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') AND (
 has_table_privilege(oid,'public.workout_rotation_steps','TRUNCATE,TRIGGER')
 OR has_table_privilege(oid,'public.workout_rotations','TRUNCATE,TRIGGER'));
SELECT p.oid::regprocedure FROM pg_proc p
WHERE p.pronamespace='ironlog_private'::regnamespace
 AND (p.prosecdef OR has_function_privilege('authenticated',p.oid,'EXECUTE')
      OR has_function_privilege('anon',p.oid,'EXECUTE'));
SELECT c.relname FROM pg_class c WHERE c.relnamespace='public'::regnamespace
 AND c.relname IN ('workouts','workout_exercises','workout_sets','exercise_tracking_preferences')
 AND NOT EXISTS (SELECT 1 FROM pg_policy pol WHERE pol.polrelid=c.oid
     AND 'ironlog_writer'::regrole=ANY(pol.polroles) AND pol.polqual IS NOT NULL
     AND pol.polwithcheck IS NOT NULL);

-- Require the definition-time binding to auth.uid() on managed Supabase.
WITH identity_function AS (
    SELECT to_regprocedure('ironlog_private.request_user()') AS fn
)
SELECT 'writer identity binding' AS problem FROM identity_function i
LEFT JOIN pg_proc p ON p.oid=i.fn
WHERE i.fn IS NULL OR p.prosecdef OR p.provolatile <> 's'
    OR p.prorettype <> 'uuid'::regtype OR p.prosqlbody IS NULL
    OR NOT has_function_privilege('ironlog_writer',i.fn,'EXECUTE')
    OR NOT has_function_privilege('ironlog_writer','auth.uid()','EXECUTE')
    OR has_function_privilege('anon',i.fn,'EXECUTE')
    OR has_function_privilege('authenticated',i.fn,'EXECUTE')
    OR NOT EXISTS (SELECT 1 FROM pg_depend dep WHERE dep.classid='pg_proc'::regclass
        AND dep.objid=i.fn AND dep.refclassid='pg_proc'::regclass
        AND dep.refobjid='auth.uid()'::regprocedure)
    OR strpos(pg_get_functiondef(
        'ironlog_private.save_session(boolean,jsonb,uuid,text,date,text,jsonb,boolean)'::regprocedure),
        'v_user_id uuid := ironlog_private.request_user();') = 0;

-- Immediately after migration only. Require no unexpected versioned data.
SELECT 'workouts' AS unexpected_initial_state WHERE EXISTS (
    SELECT 1 FROM public.workouts WHERE session_revision <> 0 OR last_request_id IS NOT NULL
)
UNION ALL SELECT 'workout_rotations' WHERE EXISTS (
    SELECT 1 FROM public.workout_rotations WHERE rotation_revision <> 0
)
UNION ALL SELECT 'receipts' WHERE EXISTS (SELECT 1 FROM ironlog_private.receipts)
UNION ALL SELECT 'preferences' WHERE EXISTS (SELECT 1 FROM public.exercise_tracking_preferences);
COMMIT;
