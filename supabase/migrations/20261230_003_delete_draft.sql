-- Reserve session IDs independently of workout rows, including after deletion.
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TABLE ironlog_private.reserved_sessions (id uuid PRIMARY KEY);
REVOKE ALL ON ironlog_private.reserved_sessions FROM PUBLIC, anon, authenticated;
GRANT INSERT ON ironlog_private.reserved_sessions TO ironlog_writer;
ALTER TABLE ironlog_private.reserved_sessions ENABLE ROW LEVEL SECURITY;
CREATE POLICY reserve_id ON ironlog_private.reserved_sessions FOR INSERT
    TO ironlog_writer WITH CHECK (true);

-- Only actual inserts fire this trigger. An existing session replay uses
-- ON CONFLICT DO NOTHING and still follows the original receipt checks.
CREATE FUNCTION ironlog_private.reserve_session() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    INSERT INTO ironlog_private.reserved_sessions(id) VALUES(NEW.id);
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION ironlog_private.reserve_session() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER reserve_session AFTER INSERT ON public.workouts
    FOR EACH ROW EXECUTE FUNCTION ironlog_private.reserve_session();

-- The existing writer ownership policy also applies to DELETE.
GRANT DELETE ON public.workouts TO ironlog_writer;
CREATE FUNCTION public.ironlog_delete_draft(p_id uuid, p_revision integer)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    owner_id uuid := ironlog_private.request_user();
BEGIN
    -- DELETE locks the same row as save_session and rechecks the predicates
    -- after a concurrent update. Owned child rows cascade in this transaction.
    DELETE FROM public.workouts WHERE id=p_id AND user_id=owner_id
        AND status='draft' AND session_revision=p_revision;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Draft unavailable or changed. Refresh and review.';
    END IF;
    -- Older sessions predate the insert trigger.
    INSERT INTO ironlog_private.reserved_sessions(id) VALUES(p_id) ON CONFLICT DO NOTHING;
    RETURN p_id;
END;
$$;
REVOKE ALL ON FUNCTION public.ironlog_delete_draft(uuid,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ironlog_delete_draft(uuid,integer) TO authenticated;
GRANT ironlog_writer TO CURRENT_USER;
GRANT CREATE ON SCHEMA public, ironlog_private TO ironlog_writer;
ALTER FUNCTION ironlog_private.reserve_session() OWNER TO ironlog_writer;
ALTER FUNCTION public.ironlog_delete_draft(uuid,integer) OWNER TO ironlog_writer;
REVOKE CREATE ON SCHEMA public, ironlog_private FROM ironlog_writer;
REVOKE ironlog_writer FROM CURRENT_USER;
NOTIFY pgrst, 'reload schema';
COMMIT;
