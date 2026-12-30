BEGIN;
SET LOCAL lock_timeout = '5s';

-- Bind the platform function at definition time. The restricted writer can
-- execute auth.uid() but cannot resolve names in the managed auth schema.
CREATE FUNCTION ironlog_private.request_user() RETURNS uuid
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
RETURN auth.uid();
REVOKE ALL ON FUNCTION ironlog_private.request_user() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION ironlog_private.request_user() TO ironlog_writer;

DO $patch$
DECLARE
    worker regprocedure := 'ironlog_private.save_session(boolean,jsonb,uuid,text,date,text,jsonb,boolean)'::regprocedure;
    definition text := pg_get_functiondef(worker);
    original constant text := 'v_user_id uuid := auth.uid();';
BEGIN
    IF strpos(definition, original) = 0 OR NOT has_function_privilege('ironlog_writer','auth.uid()','EXECUTE') THEN
        RAISE EXCEPTION 'Unexpected worker or missing auth.uid execution privilege';
    END IF;
    EXECUTE replace(definition, original, 'v_user_id uuid := ironlog_private.request_user();');
END;
$patch$;
COMMIT;
