/** Editable set layouts, measurement conversion and stored identities for WorkoutLogger. */
import { DEFAULT_EXERCISE_UNIT, KG_PER_LB } from "./exerciseWeights.js";

// 01. Explicit conversions of editable inputs only
/** Use only saved cards for the active account, including empty draft cards. */
export function trackingPreference(savedCards, userId, exerciseId) {
  let latest;
  for (const card of savedCards) {
    if (card.user_id !== userId || card.exercise_id !== exerciseId) continue;
    if (!latest || Date.parse(card.created_at) > Date.parse(latest.created_at)) latest = card;
  }
  return {
    weight_unit: latest?.weight_unit || DEFAULT_EXERCISE_UNIT,
    tracking_mode: latest?.tracking_mode || "standard",
  };
}

const present = value => value !== "" && value != null;
const sides = ["left", "right"];

/** Return new rows or throw before replacing any card data. */
export function switchMode(card, target, choice) {
  const mode = card.tracking_mode || "standard";
  if (mode === target) return card;
  const rows = card.rows.map(row => {
    const { weight = "", reps = "", left_weight = "", right_weight = "",
      left_reps = "", right_reps = "", ...rest } = row;
    const left = mode === "separate" ? left_weight : weight;
    const right = mode === "separate" ? right_weight : weight;
    const equal = present(left) === present(right) && Number(left) === Number(right);
    if (target !== "separate" && !equal && !sides.includes(choice)) {
      throw new Error("Choose which side's weight to keep.");
    }
    const shared = choice === "right" ? right : left;
    if (target === "timed") {
      if ([reps, left_reps, right_reps].some(present) && !choice) {
        throw new Error("Switching to time will remove entered repetitions.");
      }
      return { ...rest, weight: shared, duration_seconds: rest.duration_seconds ?? "" };
    }
    if (mode === "timed" && present(rest.duration_seconds)) {
      if (!choice) throw new Error("Switching to repetitions will remove entered times.");
      rest.duration_seconds = null;
    }
    if (target === "standard") {
      if ([left_reps, right_reps].some(present) && !sides.includes(choice)) {
        throw new Error("Choose which side to keep.");
      }
      return { ...rest, weight: shared, reps: choice === "right" ? right_reps : left_reps };
    }
    if (mode === "standard" && present(reps) && ![...sides, "both"].includes(choice)) {
      throw new Error("Choose left, right or both for entered reps.");
    }
    return {
      ...rest,
      ...(target === "shared" ? { weight: shared } : { left_weight: left, right_weight: right }),
      left_reps: mode !== "standard" ? left_reps : choice === "right" ? "" : reps,
      right_reps: mode !== "standard" ? right_reps : choice === "left" ? "" : reps,
    };
  });
  return { ...card, tracking_mode: target, rows, saved: false };
}

// 02. Versioned RPC and history shapes
export const fields = {
  standard: ["weight", "reps"],
  timed: ["weight", "duration_seconds"],
  shared: ["weight", "left_reps", "right_reps"],
  separate: ["left_weight", "left_reps", "right_weight", "right_reps"],
};

export const fieldNames = {
  weight: "Weight", reps: "Reps", left_weight: "Left weight", right_weight: "Right weight",
  left_reps: "Left reps", right_reps: "Right reps", duration_seconds: "Time (mm:ss)",
};

function entered(row, keys) {
  return row.cloud_id || keys.some(key => present(row[key])) ||
    present(row.duration_seconds) || present(row.distance_km) || present(row.notes);
}

function valid(key, value, draft) {
  const n = Number(value);
  if (key.endsWith("weight")) return Number.isFinite(n) && n >= 0 && n < 1000000;
  return Number.isInteger(n) && n >= (draft ? 0 : 1) && n <= 2147483647;
}

/** Ignore unused trailing rows. A gap before an entered set needs review. */
export function setIssues(cards, includeEmpty = true) {
  const issues = [];
  for (const card of cards) {
    const keys = fields[card.tracking_mode || "standard"];
    const last = card.rows.findLastIndex(row => entered(row, keys));
    if (last < 0 && !includeEmpty) continue;
    for (let index = 0; index <= Math.max(last, 0); index++) {
      const row = card.rows[index] || {};
      const invalid = keys.filter(key => !present(row[key]) || !valid(key, row[key], false));
      if (!invalid.length) continue;
      const reason = last < 0 ? "No sets entered" : !entered(row, keys) ? "Skipped set" : "";
      const details = invalid.map(key => {
        if (!present(row[key])) return fieldNames[key] + " missing";
        return fieldNames[key] + (key.endsWith("weight") ? " must be 0 to under 1,000,000" :
          key === "duration_seconds" ? " must be positive" : " must be a positive integer");
      });
      issues.push({cardId:card.id, index, invalid,
        message: card.name + " - set " + (index + 1) + ": " + [reason, ...details].filter(Boolean).join(", ")});
    }
  }
  return issues;
}

/** Keep internal gaps in drafts and omit only trailing placeholders. */
export function trackingPayload(card, {draft = false} = {}) {
  const tracking_mode = card.tracking_mode || "standard";
  const keys = fields[tracking_mode];
  let nextNumber = Math.max(0, ...card.rows.map(row => row.set_number || 0));
  const last = card.rows.findLastIndex(row => entered(row, keys));
  const sets = card.rows.slice(0, last + 1)
    .map(row => {
      const set = { set_number: row.set_number || ++nextNumber };
      if (row.cloud_id) set.id = row.cloud_id;
      for (const key of ["duration_seconds", "distance_km", "notes"]) {
        if (row[key] !== undefined) set[key] = row[key];
      }
      for (const key of keys) {
        const value = present(row[key]) ? Number(row[key]) : null;
        if (value !== null && !valid(key, value, draft)) {
          throw new Error("Invalid " + key);
        }
        set[key] = value;
      }
      return set;
    });
  return {
    exercise_id: card.exercise_id, weight_unit: card.weight_unit || DEFAULT_EXERCISE_UNIT,
    tracking_mode, sets, ...(card.notes !== undefined && {notes: card.notes}),
  };
}

/** Copy measurements only. Today's notes follow the displayed set positions. */
export function copyTrackingRows(previous, unit, currentRows = []) {
  const mode = previous.tracking_mode || "standard";
  const missing = currentRows.findIndex((row, index) => row.notes && index >= previous.sets.length);
  if (missing !== -1) {
    throw new Error(`Copy stopped. The previous workout has fewer sets and would discard today's note on set ${missing + 1}. Your sets are unchanged.`);
  }
  return previous.sets.map((set, index) => {
    const row = {};
    if (currentRows[index]?.notes) row.notes = currentRows[index].notes;
    for (const key of ["duration_seconds", "distance_km"]) {
      if (present(set[key])) row[key] = set[key];
    }
    for (const key of fields[mode]) {
      if (key === "duration_seconds") continue;
      const value = set[key] ?? (key === "weight" ? set.weight_kg : null);
      const from = key === "weight" && set.weight == null ? "kg" : set.weight_unit || previous.weight_unit || "kg";
      const factor = unit === from ? 1 : from === "lbs" ? KG_PER_LB : 1 / KG_PER_LB;
      row[key] = !present(value) ? "" : key.endsWith("weight")
        ? String(Number((value * factor).toFixed(2))) : String(value);
    }
    return row;
  });
}

// 03. Unit changes
/** Keep source precision in the rows. Round only when rendering the inputs. */
export function changeTrackingUnit(card, unit) {
  if (card.weight_unit === unit) return card;
  const rows = card.rows.map(row => {
    const next = { ...row };
    for (const key of ["weight", "left_weight", "right_weight"]) {
      if (present(row[key])) {
        const kilos = card.weight_unit === "kg" ? Number(row[key]) : row[key] * KG_PER_LB;
        next[key] = String(Number((unit === "kg" ? kilos : kilos / KG_PER_LB).toFixed(card.tracking_mode === "timed" ? 2 : 8)));
      }
    }
    return next;
  });
  return { ...card, weight_unit: unit, rows, saved: false };
}

// 04. Editing a stored snapshot is different from copying a previous workout.
/** Keep database identities and optional metrics until the next confirmed read. */
export function restoreTrackingCard(card) {
  const mode = card.tracking_mode || "standard";
  const rows = [...card.workout_sets].sort((a,b) => a.set_number - b.set_number).map(set => {
    const row = {
      id: set.id, cloud_id: set.id, set_number: set.set_number, notes: set.notes,
      duration_seconds: set.duration_seconds, distance_km: set.distance_km,
    };
    for (const key of fields[mode]) {
      if (key !== "duration_seconds") row[key] = present(set[key]) ? String(set[key]) : "";
    }
    return row;
  });
  return {
    id: card.id, cloud_id: card.id, exercise_id: card.exercise_id, name: card.exercise_name,
    tracking_mode: mode, weight_unit: card.weight_unit || "kg", notes: card.notes, rows,
  };
}
