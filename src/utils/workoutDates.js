/** Workout calendar dates for App state, recovery and the save RPC. */

// 01. Local calendar boundaries
function localDate(date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map(value => String(value).padStart(2, "0")).join("-");
}

/** Capture both values from the same instant for manual and planned starts. */
export function startWorkout(userId, now = new Date()) {
  return {
    id: crypto.randomUUID(),
    owner_user_id: userId,
    started_at: now.toISOString(),
    workout_date: localDate(now),
    name: "Workout",
    notes: "",
    sets: [],
  };
}

function validDay(date) {
  return typeof date === "string" && !date.startsWith("0000-") && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    Number.isFinite(Date.parse(date)) && new Date(date).toISOString().startsWith(date);
}

/** A cloud insert or update can occur days after the workout began. */
export function originalDate({ workout_date: date, started_at: start }) {
  if (validDay(date)) return date;

  if (typeof start !== "string" || !validDay(start.slice(0, 10)) || !/T.*(Z|[+-]\d\d:\d\d)$/.test(start) ||
      !Number.isFinite(Date.parse(start))) return "";
  // A recorded offset carries its own calendar day. UTC-only legacy
  // timestamps can only be interpreted in the device's local zone.
  return start.endsWith("Z") ? localDate(new Date(start)) : start.slice(0, 10);
}

/** Include today and the six preceding calendar days, even across DST. */
export function recentWorkoutCount(workouts, now = new Date()) {
  const first = new Date(now);
  first.setDate(first.getDate() - 6);
  const from = localDate(first);
  const through = localDate(now);
  return workouts.filter(({ workout_date }) =>
    workout_date >= from && workout_date <= through
  ).length;
}

/** Cloud v3 lacks rotation and exact start metadata. Only reuse a matching local session. */
export function recoverCloudWorkout(draft, local, userId) {
  const same = local?.owner_user_id === userId && local.cloud_id === draft.id;
  return {
    id: draft.id,
    // Reload the card editor even when resuming the same cloud session.
    editor_id: crypto.randomUUID(),
    owner_user_id: userId,
    cloud_id: draft.id,
    name: draft.name,
    workout_date: (same && originalDate(local)) || originalDate(draft),
    notes: draft.notes || "",
    sets: [],
    session_revision: draft.session_revision,
    last_request_id: draft.last_request_id,
    source_plan_id: draft.source_plan_id ?? draft.plan_id ?? (same ? local.source_plan_id : undefined),
    rotation_revision: draft.rotation_revision ?? (same ? local.rotation_revision : undefined),
    start_source: same && !draft.started_at && local.started_at ? "matching-local-draft" : undefined,
    started_at: draft.started_at ?? (same ? local.started_at : undefined),
    rotation_id: draft.rotation_id ?? (same ? local.rotation_id : undefined),
    rotation_step_id: draft.rotation_step_id ?? (same ? local.rotation_step_id : undefined),
    rotation_position: draft.rotation_position ?? (same ? local.rotation_position : undefined),
  };
}

// 02. Recovery never replaces a known date or generates a historical instant.
/** Apply only a confirmed calendar date to the still-open, undated draft. */
export function confirmMissingDate(draft, day, now = new Date()) {
  if (!draft || originalDate(draft) || !validDay(day) || day > localDate(now)) return draft;
  return { ...draft, workout_date: day };
}

/** Recover metadata without replacing local exercise edits with cloud rows. */
export function recoverMissingDate(draft, cloudDrafts, userId) {
  if (!draft?.cloud_id || draft.owner_user_id !== userId || originalDate(draft)) return draft;
  const match = cloudDrafts.find(item => item.id === draft.cloud_id);
  const day = match && originalDate(match);
  return day ? { ...draft, workout_date: day } : draft;
}

/** Only legacy sessions use the client-side rotation queue. */
export function usesLegacyRotation(item) {
  return !!item && !item.last_request_id && item.save_version !== 2 && !item.p_context;
}
