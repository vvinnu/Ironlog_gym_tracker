-- Proposal only. Requires the two previously applied session migrations.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Reuse the existing weight, generated weight_kg and integer duration_seconds.
ALTER TABLE public.exercise_tracking_preferences
    DROP CONSTRAINT exercise_tracking_preferences_tracking_mode_check,
    ADD CONSTRAINT exercise_tracking_preferences_tracking_mode_check
        CHECK (tracking_mode IN ('standard','shared','separate','timed'));
ALTER TABLE public.workout_exercises
    DROP CONSTRAINT workout_exercises_tracking_mode_check,
    ADD CONSTRAINT workout_exercises_tracking_mode_check
        CHECK (tracking_mode IN ('standard','shared','separate','timed'));

-- Historical rows keep the strict checks. Only the RPC can mark draft rows.
-- The flag is cleared on every retained set before completing the parent.
ALTER TABLE public.workout_sets
    ADD COLUMN draft_only boolean NOT NULL DEFAULT false,
    DROP CONSTRAINT workout_sets_reps_check,
    DROP CONSTRAINT workout_sets_left_reps_check,
    DROP CONSTRAINT workout_sets_right_reps_check,
    DROP CONSTRAINT workout_sets_duration_seconds_check,
    DROP CONSTRAINT set_has_measurement,
    DROP CONSTRAINT set_mode_shape,
    ADD CONSTRAINT workout_sets_reps_check CHECK (reps > 0 OR (draft_only AND reps = 0)),
    ADD CONSTRAINT workout_sets_left_reps_check CHECK (left_reps > 0 OR (draft_only AND left_reps = 0)),
    ADD CONSTRAINT workout_sets_right_reps_check CHECK (right_reps > 0 OR (draft_only AND right_reps = 0)),
    ADD CONSTRAINT workout_sets_duration_seconds_check CHECK (duration_seconds > 0 OR (draft_only AND duration_seconds = 0)),
    ADD CONSTRAINT set_has_measurement CHECK (
        draft_only OR weight IS NOT NULL OR reps IS NOT NULL OR left_weight IS NOT NULL
        OR right_weight IS NOT NULL OR left_reps IS NOT NULL OR right_reps IS NOT NULL
        OR duration_seconds IS NOT NULL OR distance_km IS NOT NULL
    ),
    ADD CONSTRAINT set_mode_shape CHECK (
        (tracking_mode = 'standard' AND left_weight IS NULL AND right_weight IS NULL
            AND left_reps IS NULL AND right_reps IS NULL)
        OR (tracking_mode = 'shared' AND left_weight IS NULL AND right_weight IS NULL AND reps IS NULL)
        OR (tracking_mode = 'separate' AND weight IS NULL AND reps IS NULL)
        OR (tracking_mode = 'timed' AND reps IS NULL AND left_weight IS NULL AND right_weight IS NULL
            AND left_reps IS NULL AND right_reps IS NULL)
    );

-- Validate transitions only. Never rewrite or reclassify historical workouts.
CREATE FUNCTION ironlog_private.require_complete_sets() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $guard$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.workout_exercises
                   WHERE workout_id=NEW.id AND user_id=NEW.user_id)
       OR EXISTS (
        SELECT 1 FROM public.workout_exercises c
        LEFT JOIN public.workout_sets s ON s.workout_exercise_id=c.id AND s.user_id=c.user_id
        WHERE c.workout_id=NEW.id AND c.user_id=NEW.user_id AND (
            s.id IS NULL OR s.draft_only OR
            CASE c.tracking_mode
                WHEN 'standard' THEN s.weight IS NULL OR s.reps IS NULL
                WHEN 'shared' THEN s.weight IS NULL OR s.left_reps IS NULL OR s.right_reps IS NULL
                WHEN 'separate' THEN s.left_weight IS NULL OR s.right_weight IS NULL
                    OR s.left_reps IS NULL OR s.right_reps IS NULL
                WHEN 'timed' THEN s.weight IS NULL OR s.duration_seconds IS NULL
                ELSE true
            END
        )
    ) THEN
        RAISE EXCEPTION 'Complete every exercise and entered set before finishing';
    END IF;
    RETURN NEW;
END;
$guard$;
REVOKE ALL ON FUNCTION ironlog_private.require_complete_sets() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER require_complete_sets BEFORE INSERT OR UPDATE OF status ON public.workouts
    FOR EACH ROW WHEN (NEW.status = 'completed')
    EXECUTE FUNCTION ironlog_private.require_complete_sets();

-- Patch the verified private worker only. Keep public signatures, identity,
-- receipts, explicit removals, locking, ownership and rotation logic intact.
DO $patch$
DECLARE
    worker regprocedure := 'ironlog_private.save_session(boolean,jsonb,uuid,text,date,text,jsonb,boolean)'::regprocedure;
    definition text := pg_get_functiondef(worker);
    patch record;
BEGIN
    IF strpos(definition, 'v_user_id uuid := ironlog_private.request_user();') = 0 THEN
        RAISE EXCEPTION 'Expected the rehearsed writer identity migration';
    END IF;
    FOR patch IN SELECT * FROM (VALUES
        ($a$WHEN 'standard' THEN ARRAY['weight','reps']$a$,
         $b$WHEN 'standard' THEN ARRAY['weight','reps']
                    WHEN 'timed' THEN ARRAY['weight','duration_seconds']$b$),
        ($a$left_weight,right_weight,left_reps,right_reps,duration_seconds,distance_km,notes)$a$,
         $b$left_weight,right_weight,left_reps,right_reps,duration_seconds,distance_km,notes,draft_only)$b$),
        ($a$v_duration,v_distance,coalesce(v_set->>'notes',v_old_set.notes,''))$a$,
         $b$v_duration,v_distance,coalesce(v_set->>'notes',v_old_set.notes,''),NOT p_complete)$b$),
        ($a$distance_km=excluded.distance_km,notes=excluded.notes;$a$,
         $b$distance_km=excluded.distance_km,notes=excluded.notes,draft_only=excluded.draft_only;$b$)
    ) AS edits(original,replacement) LOOP
        IF array_length(string_to_array(definition, patch.original),1) IS DISTINCT FROM 2 THEN
            RAISE EXCEPTION 'Unexpected session worker. Review before upgrading';
        END IF;
        definition := replace(definition,patch.original,patch.replacement);
    END LOOP;
    EXECUTE definition;
END;
$patch$;
NOTIFY pgrst, 'reload schema';
COMMIT;
