/** Session snapshots, acknowledgement checks and account-scoped recovery. */
import { originalDate } from "./workoutDates.js";
import { restoreTrackingCard, trackingPayload } from "./trackingModes.js";

// Both production migrations and preservation checks passed on 2026-12-30.
export const SESSION_V2 = true;

// 01. Persist the returned request under the owner before sending it.
/** Build once per logical save. Replay the exact stored object on network failure. */
export function sessionRequest(workout, cards, complete) {
  const date = originalDate(workout);
  const id = workout.cloud_id || workout.id;
  if (!workout.name?.trim() || workout.name.trim().length > 120) throw new Error("Enter a workout name of 1 to 120 characters.");
  if (!id || !date) throw new Error("Missing session identity or date");
  if (workout.cloud_id && !Number.isInteger(workout.session_revision)) {
    throw new Error("Refresh cloud revision before saving");
  }
  if (workout.rotation_id && workout.rotation_revision == null) {
    throw new Error("Missing original rotation revision");
  }
  return {
    p_context: {
      snapshot: "complete-v2",
      owner_user_id: workout.owner_user_id,
      start_source: workout.start_source ?? null,
      removed_card_ids: [...(workout.removed_card_ids || [])],
      removed_set_ids: [...(workout.removed_set_ids || [])],
      session_id: id,
      request_id: crypto.randomUUID(),
      revision: workout.session_revision ?? 0,
      started_at: workout.started_at ?? null,
      source_plan_id: workout.source_plan_id ?? workout.plan_id ?? null,
      rotation_id: workout.rotation_id ?? null,
      rotation_step_id: workout.rotation_step_id ?? null,
      rotation_position: workout.rotation_position ?? null,
      rotation_revision: workout.rotation_revision ?? null,
    },
    p_workout_id: workout.cloud_id ?? null,
    p_name: workout.name.trim(),
    p_workout_date: date,
    p_notes: workout.notes || "",
    p_exercises: cards.map(trackingPayload),
    p_complete: complete,
  };
}

// 02. JSON object key order is not significant. Set and card array order is.
export function canonical(value) {
  return JSON.stringify(value, (_, item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return item;
    return Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]));
  });
}

/** Row metadata can authorize an exact replay, never a successful acknowledgement. */
export function reconcileRequest(request, read, userId) {
  const context = request.p_context;
  if (!userId || context.owner_user_id !== userId) return "conflict";
  if (!read || read.error || read.data === undefined) return "pending";
  const row = read.data;
  if (row === null) return request.p_workout_id ? "conflict" : "retry";
  if (row.user_id !== userId || row.id !== context.session_id) return "conflict";
  if (row.last_request_id === context.request_id) {
    return row.session_revision === context.revision + 1 &&
      row.status === (request.p_complete ? "completed" : "draft") ? "retry" : "conflict";
  }
  return request.p_workout_id && row.status === "draft" && row.session_revision === context.revision
    ? "retry" : "conflict";
}

/** Validate the full database-confirmed request before allowing local reconciliation. */
export function confirmsRequest(request, result) {
  const ack = result?.data;
  return !!ack && !result.error && ack.id === request.p_context.session_id &&
    ack.revision === request.p_context.revision + 1 &&
    ack.status === (request.p_complete ? "completed" : "draft") &&
    canonical(ack.request) === canonical(request);
}

// 03. Transport boundary.
/** Store before sending. Only the caller can retire a confirmed request after durable local merge. */
export async function savePending({ storage, userId, request, read, send }) {
  if (!userId || request.p_context.owner_user_id !== userId) return { status: "conflict" };
  const key = pendingKey(userId, request.p_context.session_id);
  const saved = storage.getItem(key);
  const body = canonical(request);
  if (saved && saved !== body) return { status: "conflict" };
  if (!saved) storage.setItem(key, body);
  const pending = JSON.parse(body);
  try {
    if (saved) {
      const action = reconcileRequest(pending, await read(pending.p_context.session_id), userId);
      if (action !== "retry") return { status: action };
    }
    const result = await send(JSON.parse(body));
    if (!confirmsRequest(pending, result) || storage.getItem(key) !== body) {
      return { status: "pending", error: result?.error };
    }
    return { status: "acknowledged", data: result.data, key };
  } catch (error) {
    return { status: "pending", error };
  }
}

// 04. Restore server identities while keeping local targets and unfilled inputs.
export function pendingKey(userId, id) {
  return "ironlog-pending-v2:" + userId + ":" + id;
}

/** Only reconcile the exact revision acknowledged by the server. */
export function mergeDraft(workout, cards, request, row) {
  if (reconcileRequest(request, {data:row}, workout.owner_user_id) !== "retry" ||
      !row || row.last_request_id !== request.p_context.request_id || row.status !== "draft" ||
      row.workout_exercises.length !== cards.length) {
    throw new Error("Draft changed. Review the latest cloud workout before continuing.");
  }
  const merged = cards.map((card, index) => {
    const stored = row.workout_exercises.find(item => item.exercise_id === card.exercise_id);
    const sent = request.p_exercises[index];
    if (!stored?.id || stored.workout_sets.length !== sent.sets.length ||
        sent.exercise_id !== card.exercise_id || canonical(trackingPayload(card)) !== canonical(sent)) {
      throw new Error("Draft contents changed during the save.");
    }
    const saved = restoreTrackingCard(stored);
    let next = 0;
    const rows = card.rows.map(input => {
      if (!trackingPayload({...card, rows:[input]}).sets.length) return input;
      const set = sent.sets[next++];
      const match = saved.rows.find(item => item.set_number === set.set_number);
      if (!match?.cloud_id || (set.id && set.id !== match.cloud_id)) throw new Error("Set identity changed.");
      return {...match, id:input.id};
    });
    // Compact confirmed gaps so subsequent additions follow stored set numbers.
    rows.sort((a,b) => (a.set_number ?? Infinity) - (b.set_number ?? Infinity));
    return {...card, ...saved, id:card.id, rows, saved:true};
  });
  return {
    cards: merged,
    workout: {...workout, cloud_id:row.id, session_revision:row.session_revision,
      last_request_id:row.last_request_id, save_version:2, removed_card_ids:[], removed_set_ids:[]},
  };
}

/** Adopt only an explicitly reviewed baseline draft. Never infer deletions or a rotation generation. */
export function adoptLegacy(workout, cards, row) {
  if (!row || row.user_id !== workout.owner_user_id || row.id !== workout.cloud_id ||
      row.status !== "draft" || row.last_request_id || row.session_revision !== 0 ||
      row.workout_date !== originalDate(workout)) {
    throw new Error("Legacy draft changed. Compare your entries with the cloud draft.");
  }
  const merged = cards.map(card => ({...card, rows:card.rows.map(input => ({...input}))}));
  for (const stored of row.workout_exercises) {
    const card = merged.find(item => item.exercise_id === stored.exercise_id);
    if (!card) throw new Error("Resume the cloud draft to review missing exercises.");
    card.cloud_id = stored.id;
    const entered = card.rows.filter(input => trackingPayload({...card, rows:[input]}).sets.length);
    for (const set of stored.workout_sets) {
      const input = entered[set.set_number - 1];
      if (!input || set.duration_seconds != null || set.distance_km != null) {
        throw new Error("Resume the cloud draft to review missing or timed sets.");
      }
      Object.assign(input, {cloud_id:set.id, set_number:set.set_number});
    }
  }
  return {cards:merged, workout:{...workout, session_revision:0,
    source_plan_id:row.plan_id ?? workout.source_plan_id,
    start_source:workout.started_at ? "matching-local-draft" : null}};
}
