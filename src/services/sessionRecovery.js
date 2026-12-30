/** Coordinate the logger's local records with the versioned Supabase save. */
import { readSession, sendSession } from "./workoutService.js";
import { canonical, adoptLegacy, mergeDraft, pendingKey, savePending, sessionRequest } from "../utils/sessionV2.js";

const sameSnapshot = (left, right) => canonical(left) === canonical(right);

// 01. Resolve missing pre-migration identities before storing the immutable request.
async function prepare(workout, cards, complete) {
  // Draft saves never ask to resolve ambiguous legacy ownership or rotation state.
  // Keep those entries locally until the existing recovery decision can be made.
  if (!complete && ((!workout.cloud_id && localStorage.getItem("ironlog-unconfirmed-v1:" + workout.owner_user_id + ":" + workout.id)) ||
      (workout.cloud_id && workout.session_revision == null) ||
      (workout.rotation_id && workout.rotation_revision == null))) {
    throw new Error("Legacy save history is uncertain. Local entries retained. Review cloud drafts and history before resuming or completing.");
  }
  if (!workout.cloud_id && localStorage.getItem("ironlog-unconfirmed-v1:" + workout.owner_user_id + ":" + workout.id) &&
      !window.confirm("A legacy save may already exist. Check drafts and history first. Create a new workout anyway?")) {
    throw new Error("Local entries retained.");
  }
  if (workout.cloud_id && workout.session_revision == null) {
    const {data, error} = await readSession(workout.cloud_id);
    if (error) throw error;
    const adopted = adoptLegacy(workout, cards, data);
    if (!window.confirm("Apply these local entries to the original cloud draft by exercise and set number? Cancel to compare first.")) {
      throw new Error("Local entries retained.");
    }
    workout = adopted.workout;
    cards = adopted.cards;
  }
  if (workout.rotation_id && workout.rotation_revision == null) {
    if (!window.confirm("The original rotation version is unknown. Save without advancing the rotation?")) {
      throw new Error("Local entries retained.");
    }
    workout = {...workout, rotation_id:null, rotation_step_id:null, rotation_position:null};
  }
  return {workout, cards};
}

// 02. Freeze the snapshot across retries and reject competing local edits.
/** A successful return means the local merge is durable or completion is confirmed. */
export async function persistVersioned(workout, cards, complete, retry, stillActive) {
  const userId = workout.owner_user_id;
  const metadata = "ironlog-active-workout:" + userId;
  const draft = "ironlog-workout-draft:" + userId;
  const key = pendingKey(userId, workout.cloud_id || workout.id);
  const saved = localStorage.getItem(key);
  if (!!saved !== retry) throw new Error("The pending save changed. Reload to recover it.");
  const originalMeta = localStorage.getItem(metadata);
  const originalCards = localStorage.getItem(draft);
  if (JSON.stringify(workout) !== originalMeta || JSON.stringify(cards) !== originalCards) {
    throw new Error("Local storage changed. Check other tabs before saving.");
  }
  let request;
  if (retry) {
    request = JSON.parse(saved);
    if (request.p_context.session_id !== (workout.cloud_id || workout.id)) throw new Error("Session mismatch.");
    const current = sessionRequest(workout, cards, request.p_complete);
    current.p_context.request_id = request.p_context.request_id;
    if (!sameSnapshot(request, current)) throw new Error("Local edits differ from the pending save. Both were kept.");
  } else {
    ({workout, cards} = await prepare(workout, cards, complete));
    request = sessionRequest(workout, cards, complete);
    if (!stillActive() || originalMeta !== localStorage.getItem(metadata) ||
        originalCards !== localStorage.getItem(draft)) throw new Error("Local draft changed.");
    localStorage.setItem(metadata, JSON.stringify(workout));
    localStorage.setItem(draft, JSON.stringify(cards));
  }
  if (!stillActive()) throw new Error("Account changed.");
  const result = await savePending({storage:localStorage, userId, request,
    read:readSession, send:sendSession});
  if (result.status !== "acknowledged") {
    if (result.error?.code === "P0001" || result.error?.code?.startsWith("23")) {
      // A definite database rejection may still be a stale replay. Never create a replacement.
      throw new Error("Save rejected. Check the cloud draft and recover your local entries.");
    }
    throw new Error(result.status === "conflict" ? "A different revision is in the cloud." :
      "Save unconfirmed. Retry the stored request.");
  }
  let merged;
  if (!request.p_complete) {
    const {data, error} = await readSession(result.data.id);
    if (error) throw error;
    merged = mergeDraft(workout, cards, request, data);
  }
  if (!stillActive() || localStorage.getItem(metadata) !== JSON.stringify(workout) ||
      localStorage.getItem(draft) !== JSON.stringify(cards) ||
      !sameSnapshot(JSON.parse(localStorage.getItem(key)), request)) {
    throw new Error("The local draft changed. Pending save retained.");
  }
  if (merged) {
    localStorage.setItem(draft, JSON.stringify(merged.cards));
    try {
      localStorage.setItem(metadata, JSON.stringify(merged.workout));
    } catch (error) {
      localStorage.setItem(draft, JSON.stringify(cards));
      throw error;
    }
  } else {
    localStorage.removeItem(draft);
    localStorage.removeItem(metadata);
  }
  localStorage.removeItem(key);
  return {merged, ack:result.data};
}
