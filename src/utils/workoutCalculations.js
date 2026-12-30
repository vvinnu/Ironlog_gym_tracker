/**
 * Workout calculation utilities.
 *
 * Contains reusable calculations based on completed workout data.
 * These functions do not communicate with Supabase or modify React state.
 */

/**
 * Finds the latest completed performance for each exercise.
 *
 * Workouts are ordered newest-first by workout date, then by
 * completion/creation timestamp when multiple sessions share a date.
 *
 * Each exercise is identified by its database exercise ID,
 * not its display name.
 *
 * @param {Array} workouts - Completed workouts with flattened sets.
 * @returns {Object} Latest performance indexed by exercise ID.
 */
export function getPreviousPerformance(workouts) {
  const latest = {};

  const sortedWorkouts = [...workouts].sort((a, b) => {
    const dateDifference =
      b.workout_date.localeCompare(a.workout_date);

    if (dateDifference !== 0) return dateDifference;

    return (b.completed_at || b.created_at || "").localeCompare(
      a.completed_at || a.created_at || ""
    );
  });

  for (const workout of sortedWorkouts) {
    const groupedExercises = {};

    for (const set of workout.sets || []) {
      if (!set.exercise_id) continue;

      if (!groupedExercises[set.exercise_id]) {
        groupedExercises[set.exercise_id] = [];
      }

      groupedExercises[set.exercise_id].push({ ...set });
    }

    for (const [exerciseId, sets] of Object.entries(groupedExercises)) {
      if (latest[exerciseId]) continue;

      // 01.02 - Keep notes from the same completed session
      // that supplied this exercise's previous sets.
      latest[exerciseId] = {
        workout_date: workout.workout_date,
        workout_name: workout.name,
        workout_notes: workout.notes || "",
        exercise_notes: workout.workout_exercises?.find(card => card.exercise_id === exerciseId)?.notes || "",
        tracking_mode: sets[0]?.tracking_mode || "standard",
        weight_unit: sets[0]?.weight_unit || "kg",
        sets: sets.sort((a, b) => a.set_number - b.set_number),
      };
    }
  }

  return latest;
}
// 02. Session statistics

/** Yield one load per measured side without splitting the logged set. */
export function measurements(set) {
  if (set.tracking_mode === "timed") return [];
  if (!set.tracking_mode || set.tracking_mode === "standard") {
    return [["standard", set.weight_kg, set.reps]];
  }
  return ["left", "right"].map(side => [
    side,
    set.tracking_mode === "shared" ? set.weight_kg : set[side + "_weight_kg"],
    set[side + "_reps"],
  ]);
}

/** Sum kilogram-reps once per measurement. */
export function workoutVolume(sets) {
  let volume = 0;
  for (const set of sets) {
    for (const [, weight, reps] of measurements(set)) {
      volume += Number(weight || 0) * Number(reps || 0);
    }
  }
  return volume;
}

/** Group by library ID and side. A legacy snapshot can identify only its own card. */
export function personalRecords(sets) {
  const records = new Map();
  sets.forEach((set, index) => {
    const identity = set.exercise_id ? "exercise:" + set.exercise_id
      : set.workout_exercise_id ? "card:" + set.workout_exercise_id : "row:" + index;
    for (const [side, weight, reps] of measurements(set)) {
      if (weight == null || (set.tracking_mode === "shared" && reps == null)) continue;
      const key = identity + ":" + side;
      const kg = Number(weight);
      if (records.has(key) && records.get(key).kg >= kg) continue;
      const snapshot = set.exercise_name || "Unknown exercise";
      const name = side === "standard" ? snapshot : snapshot + " (" + side + ")";
      records.set(key, { key, name, kg });
    }
  });
  return [...records.values()];
}
