-- Run with approved full read visibility. Save totals for an immediate postflight
-- comparison with writes paused. No detailed user rows are returned.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SELECT (SELECT count(*) FROM public.exercises) AS library,
       (SELECT count(*) FROM public.workout_plans) AS plans,
       (SELECT count(*) FROM public.workout_plan_exercises) AS plan_cards,
       (SELECT count(*) FROM public.workout_rotations) AS rotations,
       (SELECT count(*) FROM public.workout_rotation_steps) AS steps,
       (SELECT count(*) FROM public.bodyweight_logs) AS measurements,
       (SELECT count(*) FROM public.workout_exercises) AS cards;
SELECT status,count(*) AS sessions,min(workout_date),max(workout_date),
       count(*) FILTER (WHERE (status='completed') <> (completed_at IS NOT NULL)
                         OR workout_date IS NULL) AS bad_dates
FROM public.workouts GROUP BY status ORDER BY status;
SELECT count(*) AS sets, sum(s.weight_kg*s.reps) AS kg_reps,
       count(*) FILTER (WHERE c.id IS NULL OR w.id IS NULL) AS broken_ownership,
       count(*) FILTER (WHERE c.weight_unit IS DISTINCT FROM s.weight_unit) AS unit_mismatch,
       count(*) FILTER (WHERE s.weight IS NULL AND s.reps IS NULL AND
          s.duration_seconds IS NULL AND s.distance_km IS NULL) AS empty_sets
FROM public.workout_sets s
LEFT JOIN public.workout_exercises c ON c.id=s.workout_exercise_id AND c.user_id=s.user_id
LEFT JOIN public.workouts w ON w.id=c.workout_id AND w.user_id=c.user_id;
SELECT count(*) AS orphan_cards FROM public.workout_exercises c
LEFT JOIN public.workouts w ON w.id=c.workout_id AND w.user_id=c.user_id
LEFT JOIN public.exercises e ON e.id=c.exercise_id AND (e.user_id IS NULL OR e.user_id=c.user_id)
WHERE w.id IS NULL OR e.id IS NULL;
SELECT count(*) AS invalid_active_rotations FROM public.workout_rotations r
WHERE r.is_active AND NOT EXISTS (SELECT 1 FROM public.workout_rotation_steps s
  WHERE s.rotation_id=r.id AND s.user_id=r.user_id AND s.position=r.next_position);

-- Same comparison before and after, while writers are paused. Keep aggregates private.
SELECT count(*) FILTER (WHERE c.notes<>'') AS noted_cards,
       count(*) FILTER (WHERE c.exercise_name='') AS missing_names
FROM public.workout_exercises c;
SELECT count(*) FILTER (WHERE notes<>'') AS noted_sets,
       count(duration_seconds) AS timed_sets, count(distance_km) AS distance_sets,
       count(*) FILTER (WHERE weight_kg IS DISTINCT FROM
         round(weight*(CASE WHEN weight_unit='lbs' THEN 0.45359237 ELSE 1 END),12)) AS kg_errors
FROM public.workout_sets;
SELECT count(*) AS invalid_dates FROM public.workouts
WHERE NOT isfinite(workout_date) OR NOT isfinite(created_at) OR NOT isfinite(completed_at);
SELECT conname,convalidated,pg_get_constraintdef(oid)
FROM pg_constraint WHERE conrelid='public.workout_sets'::regclass AND contype IN ('f','c','u');

-- Compare all baseline values while writes are paused. Use the same role,
-- timezone and PostgreSQL settings on both runs. Keep fingerprints private.
WITH baseline(rel,id,original) AS (
    SELECT 'exercises', id, to_jsonb(t) FROM public.exercises t
    UNION ALL SELECT 'bodyweight_logs', id, to_jsonb(t) FROM public.bodyweight_logs t
    UNION ALL SELECT 'workout_plans', id, to_jsonb(t) FROM public.workout_plans t
    UNION ALL SELECT 'workout_plan_exercises', id, to_jsonb(t) FROM public.workout_plan_exercises t
    UNION ALL SELECT 'workout_rotation_steps', id, to_jsonb(t) FROM public.workout_rotation_steps t
    UNION ALL SELECT 'workout_rotations', id, to_jsonb(t) - 'rotation_revision' FROM public.workout_rotations t
    UNION ALL SELECT 'workouts', id, to_jsonb(t) - ARRAY['started_at','session_revision','last_request_id',
        'source_plan_id','rotation_id','rotation_step_id','rotation_position','rotation_revision','rotation_result']
        FROM public.workouts t
    UNION ALL SELECT 'workout_exercises', id, to_jsonb(t) - 'tracking_mode' FROM public.workout_exercises t
    UNION ALL SELECT 'workout_sets', id, to_jsonb(t) - ARRAY['tracking_mode','left_weight','right_weight',
        'left_reps','right_reps','left_weight_kg','right_weight_kg'] FROM public.workout_sets t
)
SELECT rel, count(*) AS rows_present,
       encode(sha256(string_agg(sha256(convert_to(original::text,'UTF8')), ''::bytea ORDER BY id)), 'hex')
           AS baseline_sha256
FROM baseline GROUP BY rel ORDER BY rel;
COMMIT;
