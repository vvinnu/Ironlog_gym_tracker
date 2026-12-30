-- PROPOSED ONLY. Review against the deployed v3 definition before approval.
BEGIN;

SET LOCAL lock_timeout = '5s';
-- 01. Direct sessions and receipt writes belong only to the save path.
-- Rehearse as an administrator permitted to create and transfer this role.
CREATE ROLE ironlog_writer NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS;
GRANT ironlog_writer TO CURRENT_USER;


-- The existing globally unique workout PK is the client session UUID for v2.
-- Association IDs are historical snapshots, validated on insert. No cascades
-- from deleted plans or rotations into completed history.
ALTER TABLE public.workouts
    ADD COLUMN started_at timestamptz,
    ADD COLUMN session_revision integer NOT NULL DEFAULT 0 CHECK (session_revision >= 0),
    ADD COLUMN last_request_id uuid,
    ADD COLUMN source_plan_id uuid,
    ADD COLUMN rotation_id uuid,
    ADD COLUMN rotation_step_id uuid,
    ADD COLUMN rotation_position integer CHECK (rotation_position >= 0),
    ADD COLUMN rotation_revision bigint CHECK (rotation_revision >= 0),
    ADD COLUMN rotation_result text CHECK (rotation_result IN ('advanced','changed')),
    ADD CONSTRAINT session_rotation_shape CHECK (
        (rotation_id IS NULL AND rotation_step_id IS NULL AND rotation_position IS NULL
            AND rotation_revision IS NULL AND rotation_result IS NULL)
        OR (rotation_id IS NOT NULL AND rotation_step_id IS NOT NULL
            AND rotation_position IS NOT NULL AND rotation_revision IS NOT NULL
            AND source_plan_id IS NOT NULL AND (rotation_result IS NULL OR status = 'completed'))
    );

-- Increment even on wraparound and single-step rotations. Old conditional
-- position updates also invalidate outstanding suggestions.
ALTER TABLE public.workout_rotations
    ADD COLUMN rotation_revision bigint NOT NULL DEFAULT 0;
CREATE FUNCTION public.ironlog_rotation_revision() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $fn$
BEGIN
    NEW.rotation_revision := OLD.rotation_revision + 1;
    RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.ironlog_rotation_revision() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER ironlog_rotation_revision BEFORE UPDATE ON public.workout_rotations
FOR EACH ROW EXECUTE FUNCTION public.ironlog_rotation_revision();

-- Save the most recently committed preference, even if a draft card is later removed.
CREATE TABLE public.exercise_tracking_preferences (
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    exercise_id uuid NOT NULL REFERENCES public.exercises(id) ON DELETE CASCADE,
    tracking_mode text NOT NULL CHECK (tracking_mode IN ('standard','shared','separate')),
    weight_unit text NOT NULL CHECK (weight_unit IN ('kg','lbs')),
    PRIMARY KEY (user_id, exercise_id)
);
ALTER TABLE public.exercise_tracking_preferences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.exercise_tracking_preferences FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.exercise_tracking_preferences TO authenticated;
CREATE POLICY tracking_preference_owner ON public.exercise_tracking_preferences
FOR ALL TO authenticated, ironlog_writer USING (user_id = (SELECT auth.uid()))
WITH CHECK (user_id = (SELECT auth.uid()) AND EXISTS (
    SELECT 1 FROM public.exercises e WHERE e.id = exercise_id
    AND (e.user_id IS NULL OR e.user_id = (SELECT auth.uid()))
));

ALTER TABLE public.workout_exercises
    ADD COLUMN tracking_mode text NOT NULL DEFAULT 'standard'
        CHECK (tracking_mode IN ('standard', 'shared', 'separate')),
    ADD CONSTRAINT card_measurement_key UNIQUE (id, user_id, tracking_mode, weight_unit);

ALTER TABLE public.workout_sets
    ADD COLUMN tracking_mode text NOT NULL DEFAULT 'standard',
    ADD COLUMN left_weight numeric(18,8) CHECK (left_weight >= 0 AND left_weight < 1000000),
    ADD COLUMN right_weight numeric(18,8) CHECK (right_weight >= 0 AND right_weight < 1000000),
    ADD COLUMN left_reps integer CHECK (left_reps > 0),
    ADD COLUMN right_reps integer CHECK (right_reps > 0),
    ADD COLUMN left_weight_kg numeric(22,12) GENERATED ALWAYS AS
        (CASE WHEN weight_unit = 'lbs' THEN left_weight * 0.45359237 ELSE left_weight END) STORED,
    ADD COLUMN right_weight_kg numeric(22,12) GENERATED ALWAYS AS
        (CASE WHEN weight_unit = 'lbs' THEN right_weight * 0.45359237 ELSE right_weight END) STORED,
    -- Replace, rather than duplicate, the relationship used by PostgREST embeds.
    DROP CONSTRAINT workout_sets_workout_exercise_id_user_id_fkey,
    ADD CONSTRAINT set_card_measurement FOREIGN KEY (workout_exercise_id, user_id, tracking_mode, weight_unit)
        REFERENCES public.workout_exercises(id, user_id, tracking_mode, weight_unit) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
    ADD CONSTRAINT set_mode_shape CHECK (
        (tracking_mode = 'standard' AND left_weight IS NULL AND right_weight IS NULL
            AND left_reps IS NULL AND right_reps IS NULL)
        OR (tracking_mode = 'shared' AND left_weight IS NULL AND right_weight IS NULL AND reps IS NULL)
        OR (tracking_mode = 'separate' AND weight IS NULL AND reps IS NULL)
    ),
    ADD CONSTRAINT set_has_measurement CHECK (
        weight IS NOT NULL OR reps IS NOT NULL OR left_weight IS NOT NULL
        OR right_weight IS NOT NULL OR left_reps IS NOT NULL OR right_reps IS NOT NULL
        OR duration_seconds IS NOT NULL OR distance_km IS NOT NULL
    ),
    DROP CONSTRAINT workout_sets_has_value;

-- The v3 child guard checks NEW parents on update. Forbid moving a
-- completed child to a draft and serialize child edits with finalization.
CREATE FUNCTION public.ironlog_lock_workout_parent() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $guard$
DECLARE
    parent_id uuid;
    parent_status text;
BEGIN
    IF TG_TABLE_NAME = 'workout_sets' THEN
        IF TG_OP = 'UPDATE' AND NEW.workout_exercise_id IS DISTINCT FROM OLD.workout_exercise_id THEN
            RAISE EXCEPTION 'Cannot move a logged set';
        END IF;
        SELECT workout_id INTO parent_id FROM public.workout_exercises
        WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.workout_exercise_id ELSE NEW.workout_exercise_id END;
    ELSE
        IF TG_OP = 'UPDATE' AND NEW.workout_id IS DISTINCT FROM OLD.workout_id THEN
            RAISE EXCEPTION 'Cannot move a logged exercise';
        END IF;
        parent_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.workout_id ELSE NEW.workout_id END;
    END IF;
    SELECT status INTO parent_status FROM public.workouts WHERE id = parent_id FOR UPDATE;
    -- A cascading draft deletion may already have removed the parent.
    IF parent_status = 'completed' OR (parent_status IS NULL AND TG_OP <> 'DELETE') THEN
        RAISE EXCEPTION 'Workout is unavailable or completed';
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END;
$guard$;
REVOKE ALL ON FUNCTION public.ironlog_lock_workout_parent() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER lock_exercise_parent BEFORE INSERT OR UPDATE OR DELETE ON public.workout_exercises
FOR EACH ROW EXECUTE FUNCTION public.ironlog_lock_workout_parent();
CREATE TRIGGER lock_set_parent BEFORE INSERT OR UPDATE OR DELETE ON public.workout_sets
FOR EACH ROW EXECUTE FUNCTION public.ironlog_lock_workout_parent();

CREATE SCHEMA ironlog_private;
REVOKE ALL ON SCHEMA ironlog_private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA ironlog_private, public, auth TO ironlog_writer;
-- auth.uid() must already be executable by the writer through platform grants.
DO $auth$ BEGIN
    IF NOT has_function_privilege('ironlog_writer','auth.uid()','EXECUTE') THEN
        RAISE EXCEPTION 'Writer lacks auth.uid access';
    END IF;
END; $auth$;

-- Retain request identities across later revisions without retaining the workout JSON.
CREATE TABLE ironlog_private.receipts (
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    request_id uuid NOT NULL,
    session_id uuid NOT NULL,
    payload_sha256 bytea NOT NULL,
    PRIMARY KEY (user_id,request_id)
);
REVOKE ALL ON ironlog_private.receipts FROM PUBLIC, anon, authenticated;
ALTER TABLE ironlog_private.receipts ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_receipts ON ironlog_private.receipts TO ironlog_writer
    USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
GRANT SELECT, INSERT ON ironlog_private.receipts TO ironlog_writer;

DO $privileges$
DECLARE
    rel regclass;
    cols text;
    client text;
BEGIN
    FOREACH rel IN ARRAY ARRAY['public.workouts'::regclass,'public.workout_exercises'::regclass,
        'public.workout_sets'::regclass,'public.exercise_tracking_preferences'::regclass]
    LOOP
        SELECT string_agg(quote_ident(attname), ',') INTO cols FROM pg_attribute
        WHERE attrelid=rel AND attnum>0 AND NOT attisdropped;
        EXECUTE format('REVOKE ALL ON TABLE %s FROM PUBLIC, anon, authenticated',rel);
        EXECUTE format('REVOKE ALL (%s) ON TABLE %s FROM PUBLIC, anon, authenticated',cols,rel);
        EXECUTE format('GRANT SELECT ON TABLE %s TO authenticated',rel);
        FOREACH client IN ARRAY ARRAY['anon','authenticated'] LOOP
            IF has_any_column_privilege(client,rel,'INSERT,UPDATE,REFERENCES')
                OR has_table_privilege(client,rel,'DELETE,TRUNCATE,TRIGGER') THEN
                RAISE EXCEPTION 'Unexpected effective write grant on % for %',rel,client;
            END IF;
        END LOOP;
    END LOOP;
END;
$privileges$;

GRANT SELECT ON public.workout_plans, public.exercises,
    public.workout_rotations, public.workout_rotation_steps TO ironlog_writer;
GRANT UPDATE(next_position) ON public.workout_rotations TO ironlog_writer;
GRANT SELECT, INSERT ON public.workouts, public.exercise_tracking_preferences TO ironlog_writer;
GRANT UPDATE(name,notes,started_at,source_plan_id,rotation_id,rotation_step_id,rotation_position,
    rotation_revision,session_revision,last_request_id,status,completed_at,rotation_result)
    ON public.workouts TO ironlog_writer;
GRANT UPDATE(tracking_mode,weight_unit) ON public.exercise_tracking_preferences TO ironlog_writer;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.workout_exercises, public.workout_sets TO ironlog_writer;
CREATE POLICY save_plans ON public.workout_plans FOR SELECT TO ironlog_writer USING (user_id=auth.uid());
CREATE POLICY save_library ON public.exercises FOR SELECT TO ironlog_writer
    USING (user_id IS NULL OR user_id=auth.uid());
CREATE POLICY save_steps ON public.workout_rotation_steps FOR SELECT TO ironlog_writer USING (user_id=auth.uid());
CREATE POLICY save_rotation ON public.workout_rotations TO ironlog_writer
    USING (user_id=auth.uid()) WITH CHECK (user_id=auth.uid());
CREATE POLICY save_workouts ON public.workouts TO ironlog_writer
    USING (user_id=auth.uid()) WITH CHECK (user_id=auth.uid());
CREATE POLICY save_cards ON public.workout_exercises TO ironlog_writer
    USING (user_id=auth.uid()) WITH CHECK (user_id=auth.uid());
CREATE POLICY save_sets ON public.workout_sets TO ironlog_writer
    USING (user_id=auth.uid()) WITH CHECK (user_id=auth.uid());

-- TRUNCATE bypasses row triggers. Rotation edits must use normal row operations.
REVOKE TRUNCATE, TRIGGER ON public.workout_rotations, public.workout_rotation_steps
FROM PUBLIC, anon, authenticated;

-- Step mutations lock the parent before changing the graph. Do not acquire
-- child locks from completion: an editor may already hold a step tuple lock.
CREATE FUNCTION ironlog_private.bump_step_revision() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $step$
DECLARE
    parent uuid;
    owner_id uuid;
BEGIN
    IF TG_OP='UPDATE' AND (NEW.rotation_id,NEW.user_id) IS DISTINCT FROM (OLD.rotation_id,OLD.user_id) THEN
        RAISE EXCEPTION 'Cannot move rotation steps between parents';
    END IF;
    IF TG_OP='DELETE' THEN
        parent := OLD.rotation_id;
        owner_id := OLD.user_id;
    ELSE
        parent := NEW.rotation_id;
        owner_id := NEW.user_id;
    END IF;
    -- The parent BEFORE UPDATE trigger advances the revision, including reorders.
    UPDATE public.workout_rotations SET next_position=next_position
    WHERE id=parent AND user_id=owner_id;
    IF TG_OP='DELETE' THEN
        IF NOT FOUND AND EXISTS (SELECT 1 FROM public.workout_rotations WHERE id=parent) THEN
            RAISE EXCEPTION 'Unable to version step deletion';
        END IF;
        RETURN OLD;
    END IF;
    IF NOT FOUND THEN RAISE EXCEPTION 'Rotation unavailable'; END IF;
    RETURN NEW;
END;
$step$;
REVOKE ALL ON FUNCTION ironlog_private.bump_step_revision() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER version_rotation_steps BEFORE INSERT OR DELETE OR UPDATE
ON public.workout_rotation_steps FOR EACH ROW EXECUTE FUNCTION ironlog_private.bump_step_revision();

CREATE FUNCTION ironlog_private.save_session(
    p_legacy boolean,
    p_context jsonb,
    p_workout_id uuid,
    p_name text,
    p_workout_date date,
    p_notes text,
    p_exercises jsonb,
    p_complete boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_payload jsonb;
    v_digest bytea;
    v_receipt ironlog_private.receipts%ROWTYPE;
    v_mode text;
    v_offset integer;
    v_old_set public.workout_sets%ROWTYPE;
    v_user_id uuid := auth.uid();
    v_workout_id uuid := coalesce(p_workout_id, (p_context->>'session_id')::uuid, gen_random_uuid());
    v_request uuid := (p_context->>'request_id')::uuid;
    v_revision integer := (p_context->>'revision')::integer;
    v_plan uuid := (p_context->>'source_plan_id')::uuid;
    v_rotation uuid := (p_context->>'rotation_id')::uuid;
    v_step uuid := (p_context->>'rotation_step_id')::uuid;
    v_position_at_start integer := (p_context->>'rotation_position')::integer;
    v_generation bigint := (p_context->>'rotation_revision')::bigint;
    v_result text;
    v_next integer;
    v_row public.workouts%ROWTYPE;
    v_new boolean := false;
    v_exercise jsonb;
    v_set jsonb;
    v_exercise_id uuid;
    v_card_id uuid;
    v_position integer := 0;
    v_set_number integer;
    v_weight_unit text;
    v_duration integer;
    v_distance numeric;
    v_total_sets integer := 0;
    v_seen_exercises uuid[] := ARRAY[]::uuid[];
    v_seen_sets integer[];
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'You must be signed in to save a workout';
    END IF;

    IF p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 120 THEN
        RAISE EXCEPTION
            'Workout name must be between 1 and 120 characters';
    END IF;

    IF p_workout_date IS NULL THEN
        RAISE EXCEPTION 'Workout date is required';
    END IF;

    IF p_exercises IS NULL
       OR jsonb_typeof(p_exercises) <> 'array' THEN
        RAISE EXCEPTION 'Exercises must be a JSON array';
    END IF;

    IF p_complete IS NULL THEN
        RAISE EXCEPTION 'Completion flag is required';
    END IF;

    IF p_legacy THEN
        IF p_context IS NOT NULL THEN RAISE EXCEPTION 'Unexpected context'; END IF;
    ELSE
        IF jsonb_typeof(p_context) IS DISTINCT FROM 'object'
            OR (p_context->>'owner_user_id')::uuid IS DISTINCT FROM v_user_id
            OR (p_context->>'session_id')::uuid IS DISTINCT FROM v_workout_id
            OR v_request IS NULL OR v_revision IS NULL OR v_revision < 0
            OR (p_workout_id IS NULL AND v_revision <> 0)
            OR p_context->>'snapshot' IS DISTINCT FROM 'complete-v2'
            OR jsonb_typeof(p_context->'removed_card_ids') IS DISTINCT FROM 'array'
            OR jsonb_typeof(p_context->'removed_set_ids') IS DISTINCT FROM 'array'
            OR p_notes IS NULL THEN
            RAISE EXCEPTION 'Missing complete snapshot, session identity or revision';
        END IF;
        v_payload := jsonb_build_object('p_context',p_context,'p_workout_id',p_workout_id,
            'p_workout_date',to_char(p_workout_date,'YYYY-MM-DD'),'p_name',p_name,
            'p_notes',p_notes,'p_exercises',p_exercises,'p_complete',p_complete);
        v_digest := sha256(convert_to(v_payload::text,'UTF8'));
    END IF;

    IF p_workout_id IS NULL THEN
        INSERT INTO public.workouts (
            id, user_id, name, workout_date, notes, status, started_at,
            source_plan_id, rotation_id, rotation_step_id, rotation_position, rotation_revision
        ) VALUES (
            v_workout_id, v_user_id, btrim(p_name), p_workout_date, coalesce(p_notes,''), 'draft',
            (p_context->>'started_at')::timestamptz, v_plan, v_rotation, v_step,
            v_position_at_start, v_generation
        ) ON CONFLICT (id) DO NOTHING;
        v_new := FOUND;
    END IF;

    -- Serialize create/replay, edits and completion on the same owned row.
    SELECT * INTO v_row FROM public.workouts
    WHERE id = v_workout_id AND user_id = v_user_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Session unavailable';
    END IF;

    IF NOT p_legacy THEN
        INSERT INTO ironlog_private.receipts(user_id,request_id,session_id,payload_sha256)
        VALUES(v_user_id,v_request,v_workout_id,v_digest)
        ON CONFLICT (user_id,request_id) DO NOTHING;
        IF NOT FOUND THEN
            SELECT * INTO STRICT v_receipt FROM ironlog_private.receipts
            WHERE user_id=v_user_id AND request_id=v_request;
            IF v_receipt.session_id <> v_workout_id OR v_receipt.payload_sha256 <> v_digest THEN
                RAISE EXCEPTION 'Request ID reused with different data';
            END IF;
            IF v_new OR v_row.last_request_id IS DISTINCT FROM v_request
                OR v_row.session_revision <> v_revision+1
                OR (v_row.status='completed') <> p_complete THEN
                RAISE EXCEPTION 'Stale replay. Refresh the saved workout';
            END IF;
            RETURN jsonb_build_object('id',v_row.id,'revision',v_row.session_revision,
                'status',v_row.status,'rotation_result',v_row.rotation_result,
                'replayed',true,'request',v_payload);
        END IF;
    END IF;

    IF NOT v_new THEN
        IF v_row.status <> 'draft' OR p_workout_id IS NULL THEN
            RAISE EXCEPTION 'Session exists or already completed';
        END IF;
        IF p_legacy THEN
            IF v_row.last_request_id IS NOT NULL OR EXISTS (
                SELECT 1 FROM public.workout_exercises
                WHERE workout_id=v_workout_id AND tracking_mode <> 'standard'
            ) THEN RAISE EXCEPTION 'This session requires a newer client'; END IF;
        ELSIF v_revision <> v_row.session_revision THEN
            RAISE EXCEPTION 'Stale revision. Preserve edits and refresh';
        END IF;
        IF p_workout_date IS DISTINCT FROM v_row.workout_date THEN
            RAISE EXCEPTION 'Original workout date cannot be replaced';
        END IF;
    END IF;

    -- Validate plan and suggestion metadata on creation and first legacy adoption.
    IF NOT p_legacy AND (v_new OR v_row.last_request_id IS NULL) THEN
        IF v_row.plan_id IS NOT NULL AND v_plan IS DISTINCT FROM v_row.plan_id THEN
            RAISE EXCEPTION 'Existing plan mismatch';
        END IF;
        IF v_plan IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM public.workout_plans WHERE id=v_plan AND user_id=v_user_id
        ) THEN RAISE EXCEPTION 'Plan unavailable'; END IF;
        IF v_rotation IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM public.workout_rotation_steps s
            JOIN public.workout_rotations r ON r.id=s.rotation_id AND r.user_id=s.user_id
            WHERE s.user_id=v_user_id AND s.id=v_step AND s.rotation_id=v_rotation
              AND s.position=v_position_at_start AND s.kind='workout' AND s.plan_id=v_plan
              AND v_generation <= r.rotation_revision
        ) THEN RAISE EXCEPTION 'Rotation association unavailable'; END IF;
    ELSIF NOT p_legacy AND (v_plan,v_rotation,v_step,v_position_at_start,v_generation)
        IS DISTINCT FROM (v_row.source_plan_id,v_row.rotation_id,v_row.rotation_step_id,
                          v_row.rotation_position,v_row.rotation_revision) THEN
        RAISE EXCEPTION 'Session association changed';
    END IF;
    IF NOT v_new AND NOT p_legacy AND v_row.last_request_id IS NULL
       AND v_row.started_at IS NULL AND p_context->>'start_source'='matching-local-draft' THEN
        -- Accept only a captured start from before the first server write.
        v_row.started_at := (p_context->>'started_at')::timestamptz;
        IF v_row.started_at > v_row.created_at OR
           abs((v_row.started_at AT TIME ZONE 'UTC')::date - v_row.workout_date) > 1 THEN
            RAISE EXCEPTION 'Conflicting legacy start metadata';
        END IF;
    END IF;
    IF NOT p_legacy AND (p_context->>'started_at')::timestamptz IS DISTINCT FROM v_row.started_at THEN
        RAISE EXCEPTION 'Original start timestamp cannot be changed';
    END IF;
    IF NOT isfinite(p_workout_date) OR
       (v_row.started_at IS NOT NULL AND (NOT isfinite(v_row.started_at) OR
        abs((v_row.started_at AT TIME ZONE 'UTC')::date - v_row.workout_date) > 1)) THEN
        RAISE EXCEPTION 'Invalid start timestamp';
    END IF;

    UPDATE public.workouts
    SET name = btrim(p_name), notes = coalesce(p_notes,v_row.notes), started_at=v_row.started_at,
        source_plan_id=v_plan, rotation_id=v_rotation, rotation_step_id=v_step,
        rotation_position=v_position_at_start, rotation_revision=v_generation,
        session_revision = session_revision + 1, last_request_id = v_request
    WHERE id = v_workout_id AND user_id = v_user_id
    RETURNING * INTO STRICT v_row;

    -- A deletion must match an existing ID owned by this exact session.
    IF NOT p_legacy THEN
        FOR v_set IN SELECT value FROM jsonb_array_elements(p_context->'removed_set_ids') LOOP
            DELETE FROM public.workout_sets s USING public.workout_exercises c
            WHERE s.id=(v_set#>>'{}')::uuid AND s.user_id=v_user_id
              AND s.workout_exercise_id=c.id AND c.workout_id=v_workout_id AND c.user_id=v_user_id;
            IF NOT FOUND THEN RAISE EXCEPTION 'Unknown set removal'; END IF;
        END LOOP;
        FOR v_exercise IN SELECT value FROM jsonb_array_elements(p_context->'removed_card_ids') LOOP
            DELETE FROM public.workout_exercises c
            WHERE c.id=(v_exercise#>>'{}')::uuid AND c.workout_id=v_workout_id AND c.user_id=v_user_id
              AND NOT EXISTS (SELECT 1 FROM public.workout_sets s WHERE s.workout_exercise_id=c.id);
            IF NOT FOUND THEN RAISE EXCEPTION 'Unknown card or missing set removals'; END IF;
        END LOOP;
    END IF;
    -- Vacate positions to permit swapping existing cards without changing IDs.
    SELECT coalesce(max(position)+1,0)+jsonb_array_length(p_exercises) INTO v_offset
    FROM public.workout_exercises WHERE workout_id=v_workout_id AND user_id=v_user_id;
    UPDATE public.workout_exercises SET position=position+v_offset
    WHERE workout_id=v_workout_id AND user_id=v_user_id;

    FOR v_exercise IN SELECT value FROM jsonb_array_elements(p_exercises) LOOP
        IF jsonb_typeof(v_exercise->'sets') IS DISTINCT FROM 'array'
           OR v_exercise->>'exercise_id' IS NULL THEN RAISE EXCEPTION 'Incomplete card'; END IF;
        v_exercise_id := (v_exercise->>'exercise_id')::uuid;
        IF v_exercise_id=ANY(v_seen_exercises) THEN RAISE EXCEPTION 'Duplicate card'; END IF;
        v_seen_exercises := array_append(v_seen_exercises,v_exercise_id);
        v_mode := CASE WHEN p_legacy THEN 'standard' ELSE v_exercise->>'tracking_mode' END;
        IF p_legacy AND (coalesce(v_exercise->>'tracking_mode','standard') <> 'standard'
            OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_exercise->'sets') item
                       WHERE item->>'tracking_mode' IS NOT NULL AND item->>'tracking_mode'<>'standard')) THEN
            RAISE EXCEPTION 'Side measurements require v2';
        END IF;
        v_weight_unit := v_exercise->>'weight_unit';
        -- Updating in place preserves exercise_name, notes, IDs and creation times.
        INSERT INTO public.workout_exercises AS c
            (user_id,workout_id,exercise_id,exercise_name,weight_unit,tracking_mode,position,notes)
        VALUES (v_user_id,v_workout_id,v_exercise_id,'',v_weight_unit,v_mode,v_position,
                coalesce(v_exercise->>'notes',''))
        ON CONFLICT (workout_id,exercise_id) DO UPDATE
        SET position=excluded.position,weight_unit=excluded.weight_unit,
            tracking_mode=excluded.tracking_mode,notes=coalesce(v_exercise->>'notes',c.notes)
        WHERE c.user_id=v_user_id RETURNING id INTO STRICT v_card_id;
        v_position := v_position+1;
        v_seen_sets := ARRAY[]::integer[];
        FOR v_set IN SELECT value FROM jsonb_array_elements(v_exercise->'sets') LOOP
            IF jsonb_typeof(v_set) IS DISTINCT FROM 'object' THEN
                RAISE EXCEPTION 'Expected a set object';
            END IF;
            v_set_number := (v_set->>'set_number')::integer;
            IF v_set_number IS NULL OR v_set_number<=0 OR v_set_number=ANY(v_seen_sets) THEN
                RAISE EXCEPTION 'Duplicate or invalid set number';
            END IF;
            v_seen_sets := array_append(v_seen_sets,v_set_number);
            SELECT * INTO v_old_set FROM public.workout_sets
            WHERE workout_exercise_id=v_card_id AND set_number=v_set_number AND user_id=v_user_id;
            IF NOT p_legacy THEN
                IF (v_set->>'id')::uuid IS DISTINCT FROM v_old_set.id THEN
                    RAISE EXCEPTION 'Missing or changed set identity';
                END IF;
                IF NOT (v_set ?& CASE v_mode
                    WHEN 'standard' THEN ARRAY['weight','reps']
                    WHEN 'shared' THEN ARRAY['weight','left_reps','right_reps']
                    ELSE ARRAY['left_weight','left_reps','right_weight','right_reps'] END)
                THEN RAISE EXCEPTION 'Missing measurement field'; END IF;
            ELSIF v_old_set.id IS NOT NULL THEN
                -- Older clients can omit a measurement. Preserve it unless explicitly cleared.
                IF NOT (v_set ? 'weight') AND v_old_set.weight IS NOT NULL THEN
                    IF v_old_set.weight_unit IS DISTINCT FROM v_weight_unit THEN
                        RAISE EXCEPTION 'Supply converted weight when changing units';
                    END IF;
                    v_set := v_set || jsonb_build_object('weight',v_old_set.weight);
                END IF;
                IF NOT (v_set ? 'reps') THEN
                    v_set := v_set || jsonb_build_object('reps',v_old_set.reps);
                END IF;
            END IF;
            -- Explicit JSON null clears a supplied metric. Missing optional fields survive.
            v_duration := CASE WHEN v_set ? 'duration_seconds'
                THEN nullif(v_set->>'duration_seconds','')::integer ELSE v_old_set.duration_seconds END;
            v_distance := CASE WHEN v_set ? 'distance_km'
                THEN nullif(v_set->>'distance_km','')::numeric ELSE v_old_set.distance_km END;
            INSERT INTO public.workout_sets
                (user_id,workout_exercise_id,set_number,weight,weight_unit,reps,tracking_mode,
                 left_weight,right_weight,left_reps,right_reps,duration_seconds,distance_km,notes)
            VALUES (v_user_id,v_card_id,v_set_number,nullif(v_set->>'weight','')::numeric,
                v_weight_unit,nullif(v_set->>'reps','')::integer,v_mode,
                nullif(v_set->>'left_weight','')::numeric,nullif(v_set->>'right_weight','')::numeric,
                nullif(v_set->>'left_reps','')::integer,nullif(v_set->>'right_reps','')::integer,
                v_duration,v_distance,coalesce(v_set->>'notes',v_old_set.notes,''))
            ON CONFLICT (workout_exercise_id,set_number) DO UPDATE SET
                weight=excluded.weight,weight_unit=excluded.weight_unit,reps=excluded.reps,
                tracking_mode=excluded.tracking_mode,left_weight=excluded.left_weight,
                right_weight=excluded.right_weight,left_reps=excluded.left_reps,right_reps=excluded.right_reps,
                duration_seconds=excluded.duration_seconds,distance_km=excluded.distance_km,notes=excluded.notes;
            v_total_sets := v_total_sets+1;
        END LOOP;
        IF EXISTS (SELECT 1 FROM public.workout_sets WHERE workout_exercise_id=v_card_id
                   AND NOT (set_number=ANY(v_seen_sets))) THEN
            RAISE EXCEPTION 'Set omitted without explicit removal';
        END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM public.workout_exercises WHERE workout_id=v_workout_id
               AND NOT (exercise_id=ANY(v_seen_exercises))) THEN
        RAISE EXCEPTION 'Card omitted without explicit removal';
    END IF;

    -- Lock preferences in consistent order across simultaneous workout saves.
    INSERT INTO public.exercise_tracking_preferences AS pref (user_id, exercise_id, tracking_mode, weight_unit)
    SELECT user_id, exercise_id, tracking_mode, weight_unit
    FROM public.workout_exercises
    WHERE workout_id = v_workout_id AND user_id = v_user_id
    ORDER BY exercise_id
    ON CONFLICT (user_id, exercise_id) DO UPDATE
    SET tracking_mode = excluded.tracking_mode, weight_unit = excluded.weight_unit
    WHERE NOT p_legacy OR pref.tracking_mode='standard';

    IF p_complete THEN
        IF v_total_sets = 0 THEN
            RAISE EXCEPTION 'Record at least one set before completing a workout';
        END IF;

        IF v_row.rotation_id IS NOT NULL THEN
            v_result := 'changed';
            PERFORM 1 FROM public.workout_rotations
            WHERE id = v_row.rotation_id AND user_id = v_user_id AND is_active
              AND next_position = v_row.rotation_position
              AND rotation_revision = v_row.rotation_revision FOR UPDATE;
            IF FOUND THEN
                PERFORM 1 FROM public.workout_rotation_steps
                WHERE id = v_row.rotation_step_id AND rotation_id = v_row.rotation_id
                  AND position = v_row.rotation_position AND user_id = v_user_id
                  AND kind = 'workout' AND plan_id = v_row.source_plan_id;
                IF FOUND THEN
                    SELECT position INTO STRICT v_next FROM public.workout_rotation_steps
                    WHERE rotation_id = v_row.rotation_id AND user_id = v_user_id
                    ORDER BY (position > v_row.rotation_position) DESC, position
                    LIMIT 1;

                    UPDATE public.workout_rotations SET next_position = v_next
                    WHERE id = v_row.rotation_id AND user_id = v_user_id
                      AND rotation_revision = v_row.rotation_revision;
                    IF FOUND THEN v_result := 'advanced'; END IF;
                END IF;
            END IF;
        END IF;

        UPDATE public.workouts
        SET status = 'completed', completed_at = now(), rotation_result = v_result
        WHERE id = v_workout_id AND user_id = v_user_id AND status = 'draft'
        RETURNING * INTO STRICT v_row;
    END IF;
    RETURN jsonb_build_object('id', v_row.id, 'revision', v_row.session_revision,
        'status', v_row.status, 'rotation_result', v_row.rotation_result, 'replayed', false, 'request',v_payload);
END;
$$;

REVOKE ALL ON FUNCTION ironlog_private.save_session(boolean,jsonb,uuid,text,date,text,jsonb,boolean)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION ironlog_private.save_session(boolean,jsonb,uuid,text,date,text,jsonb,boolean)
TO ironlog_writer;

-- Only these fixed entry points cross the revoked table-write boundary.
-- Their owner has no login, table ownership or BYPASSRLS. The private worker
-- runs as that owner, still scoped by the caller's auth.uid() and RLS.
CREATE FUNCTION public.ironlog_save_session_v2(
    p_context jsonb, p_workout_id uuid, p_name text, p_workout_date date,
    p_notes text, p_exercises jsonb, p_complete boolean DEFAULT false
) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $v2$
    SELECT ironlog_private.save_session(false,p_context,p_workout_id,p_name,
        p_workout_date,p_notes,p_exercises,p_complete);
$v2$;
CREATE OR REPLACE FUNCTION public.ironlog_save_session(
    p_workout_id uuid, p_name text, p_workout_date date, p_notes text,
    p_exercises jsonb, p_complete boolean DEFAULT false
) RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $v1$
    SELECT (ironlog_private.save_session(true,NULL,p_workout_id,p_name,
        p_workout_date,p_notes,p_exercises,p_complete)->>'id')::uuid;
$v1$;

REVOKE ALL ON FUNCTION public.ironlog_save_session_v2(jsonb,uuid,text,date,text,jsonb,boolean)
FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ironlog_save_session(uuid,text,date,text,jsonb,boolean)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ironlog_save_session_v2(jsonb,uuid,text,date,text,jsonb,boolean)
TO authenticated;
GRANT EXECUTE ON FUNCTION public.ironlog_save_session(uuid,text,date,text,jsonb,boolean)
TO authenticated;
GRANT CREATE ON SCHEMA public TO ironlog_writer;
ALTER FUNCTION public.ironlog_save_session_v2(jsonb,uuid,text,date,text,jsonb,boolean) OWNER TO ironlog_writer;
ALTER FUNCTION public.ironlog_save_session(uuid,text,date,text,jsonb,boolean) OWNER TO ironlog_writer;
REVOKE CREATE ON SCHEMA public FROM ironlog_writer;
REVOKE ironlog_writer FROM CURRENT_USER;
-- Inherited permissions and stale ACLs must not defeat the explicit revocations.
DO $boundary$
DECLARE
    client text;
BEGIN
    FOREACH client IN ARRAY ARRAY['anon','authenticated'] LOOP
        IF pg_has_role(client,'ironlog_writer','MEMBER')
           OR has_table_privilege(client,'public.workout_rotation_steps','TRUNCATE,TRIGGER')
           OR has_table_privilege(client,'public.workout_rotations','TRUNCATE,TRIGGER')
           OR has_schema_privilege(client,'ironlog_private','USAGE,CREATE')
           OR has_schema_privilege(client,'public','CREATE')
           OR has_function_privilege(client,'ironlog_private.save_session(boolean,jsonb,uuid,text,date,text,jsonb,boolean)','EXECUTE')
           OR has_function_privilege(client,'public.ironlog_save_session(uuid,text,date,text,jsonb,boolean)','EXECUTE') IS DISTINCT FROM (client='authenticated')
           OR has_function_privilege(client,'public.ironlog_save_session_v2(jsonb,uuid,text,date,text,jsonb,boolean)','EXECUTE') IS DISTINCT FROM (client='authenticated')
        THEN RAISE EXCEPTION 'Unexpected schema, role or RPC grants for %',client; END IF;
    END LOOP;
    IF has_schema_privilege('ironlog_writer','public','CREATE') THEN
        RAISE EXCEPTION 'Writer must not retain CREATE';
    END IF;
END;
$boundary$;
NOTIFY pgrst, 'reload schema';
COMMIT;
