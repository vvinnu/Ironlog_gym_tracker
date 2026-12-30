
/**
 * IRONLOG — WORKOUT SERVICE
 * ============================================================
 *
 * File: src/services/workoutService.js
 * Feature: Workouts
 *
 * Responsibility:
 * Handles Supabase operations for workout sessions and
 * completed workout history.
 *
 * Dependencies:
 * - src/supabase.js
 *
 * Used by:
 * - src/App.jsx (after integration)
 *
 * Related modules:
 * - src/utils/workoutHistory.js
 * - src/utils/workoutCalculations.js
 * - src/components/WorkoutLogger.jsx
 *
 * Notes:
 * - This module handles database communication only.
 * - React state updates remain in App.jsx.
 * - Workout history normalization remains in workoutHistory.js.
 * - The save-session RPC is defined in supabase/schema.sql.
 */

import { supabase } from "../supabase";
import { SESSION_V2 } from "../utils/sessionV2.js";
import { originalDate } from "../utils/workoutDates.js";

// ============================================================
// 01. COMPLETED WORKOUT HISTORY
// ============================================================

/**
 * 01.01 - FETCH COMPLETED WORKOUTS
 *
 * Purpose:
 * Retrieves completed workouts, their exercises, and sets.
 *
 * How it works:
 * 1. Queries the workouts table.
 * 2. Includes related workout_exercises records.
 * 3. Includes workout_sets for each exercise.
 * 4. Filters for completed workouts.
 * 5. Orders workouts by date, newest first.
 *
 * Used by:
 * - App.jsx during initial data loading.
 * - App.jsx after completing a workout.
 *
 * Returns raw Supabase results.
 * The caller handles errors and normalizes the data.
 *
 * @returns {Promise<Object>} Supabase result containing data/error.
 */
export async function fetchCompletedWorkouts() {
  return supabase
    .from("workouts")
    .select("*, workout_exercises(*, workout_sets(*))")
    .eq("status", "completed")
    .order("workout_date", { ascending: false });
}

// ============================================================
// 01.02 - FETCH UNFINISHED CLOUD WORKOUTS
// ============================================================

/**
 * Retrieves the signed-in user's cloud drafts,
 * with counts only. Read the full graph on preview or resume.
 *
 * @returns {Promise<Object>} Supabase result.
 */
export async function fetchDraftWorkouts() {
  return supabase
    .from("workouts")
    .select("id,user_id,name,workout_date,updated_at,session_revision,workout_exercises(count)")
    .eq("status", "draft")
    .order("updated_at", { ascending: false });
}

// ============================================================
// 02. WORKOUT SESSION PERSISTENCE
// ============================================================

/**
 * 02.01 - SAVE WORKOUT SESSION
 *
 * Purpose:
 * Saves a workout draft or completes a workout in Supabase.
 *
 * How it works:
 * 1. Receives the active workout and prepared exercise sets.
 * 2. Calls the ironlog_save_session Supabase RPC.
 * 3. Passes the existing cloud ID when updating a draft.
 * 4. Uses the complete flag to distinguish drafts from
 *    completed sessions.
 *
 * Used by:
 * - App.jsx through its saveSession handler.
 *
 * Related module:
 * - WorkoutLogger.jsx builds the exercise payload.
 *
 * @param {Object} workout - Active workout metadata.
 * @param {Array} exercises - Prepared exercise/set payload.
 * @param {boolean} complete - Whether to complete the session.
 * @returns {Promise<Object>} Supabase result containing data/error.
 */
export async function saveWorkoutSession(
  workout,
  exercises,
  complete = false
) {
  const date = originalDate(workout);
  if (!date) {
    throw new Error("Workout start date is unknown. Confirm the original date before saving.");
  }
  if (workout.last_request_id || workout.save_version === 2 ||
      exercises.some(card => card.tracking_mode && card.tracking_mode !== "standard")) {
    throw new Error("This workout requires the updated editor. Your draft is retained.");
  }
  const result = await supabase.rpc("ironlog_save_session", {
    p_workout_id: workout.cloud_id || null,
    p_name: workout.name.trim(),
    p_workout_date: date,
    p_notes: workout.notes || "",
    p_exercises: exercises,
    p_complete: complete,
  });
  if (!result.error && (typeof result.data !== "string" ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(result.data) ||
      (workout.cloud_id && result.data !== workout.cloud_id))) {
    throw new Error("Save outcome unknown. Keep your draft and check cloud history before retrying.");
  }
  return result;
}

// 03. Gated editor reads and transport
/** Fetch owned defaults separately from previous performance. */
export function fetchTrackingPreferences(userId) {
  return supabase.from("exercise_tracking_preferences")
    .select("exercise_id,weight_unit,tracking_mode").eq("user_id", userId);
}

/** Fetch the complete graph so acknowledged inserts can be edited by ID. */
export function readSession(id) {
  return supabase.from("workouts").select("*, workout_exercises(*, workout_sets(*))")
    .eq("id", id).maybeSingle();
}

export function deleteDraft(draft) {
  return supabase.rpc("ironlog_delete_draft", {p_id:draft.id, p_revision:draft.session_revision});
}

export function sendSession(request) {
  if (!SESSION_V2) throw new Error("Versioned saves are disabled.");
  return supabase.rpc("ironlog_save_session_v2", request);
}
