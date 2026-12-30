/** Owned draft reads and acknowledgement-based local cleanup for App. */
import { pendingKey } from "./sessionV2.js";

// 01. Preview and resume must refer to the same listed revision.
export async function loadDraft(draft, userId, read) {
  const {data, error} = await read(draft.id);
  if (error || !data || data.user_id !== userId || data.id !== draft.id ||
      data.status !== "draft" || data.session_revision !== draft.session_revision ||
      data.updated_at !== draft.updated_at) {
    throw new Error("Draft unavailable or changed. Refresh and try again.");
  }
  return data;
}

export function matchesDraft(workout, userId, id) {
  return workout?.owner_user_id === userId && (workout.cloud_id || workout.id) === id;
}

// 02. Never clear another tab's replacement workout or an unacknowledged save.
export async function removeDraft(draft, userId, confirm, remove, storage) {
  if (!userId || draft.user_id !== userId || !draft.id || !Number.isInteger(draft.session_revision)) {
    throw new Error("Draft unavailable.");
  }
  const message = 'Permanently delete "' + draft.name + '" (' + draft.workout_date +
    ')? All associated exercises, recorded sets, notes and matching local edits and retries will be deleted.';
  if (!confirm(message)) return false;
  const {data, error} = await remove(draft);
  if (error || data !== draft.id) throw new Error("Deletion unconfirmed. Refresh before retrying.");
  try {
    clearMatchingDraft(storage,userId,draft.id);
    return {cleared:true};
  } catch {
    return {cleared:false};
  }
}

function clearMatchingDraft(storage,userId,id) {
  const key = "ironlog-active-workout:" + userId;
  storage.removeItem(pendingKey(userId, id));
  const local = JSON.parse(storage.getItem(key) || "null");
  if (matchesDraft(local, userId, id)) {
    storage.removeItem("ironlog-workout-draft:" + userId);
    storage.removeItem("ironlog-unconfirmed-v1:" + userId + ":" + local.id);
    storage.removeItem(key);
  }
}
