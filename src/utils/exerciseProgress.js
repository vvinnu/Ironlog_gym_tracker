/** Pure calendar and measurement calculations for completed exercise history. */
import { KG_PER_LB } from "./exerciseWeights.js";

export const modes = {standard:"Standard", shared:"Shared weight", separate:"Separate weights", timed:"Weight + Duration"};
export const day = date => Date.parse(date + "T00:00:00Z") / 86400000;
const valid = value => value != null && value !== "" && Number.isFinite(+value) && +value >= 0;
const best = values => {
  const numbers = values.filter(valid);
  return numbers.length ? Math.max(...numbers) : null;
};

// 01. Clamp rolling months to the last real date of the target month.
export function periodStart(today, months) {
  const date = new Date(today + "T00:00:00Z");
  const original = date.getUTCDate();
  date.setUTCMonth(date.getUTCMonth() - months, 1);
  const last = new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0));
  date.setUTCDate(Math.min(original,last.getUTCDate()));
  return date.toISOString().slice(0,10);
}

/** Index once by stable ID. Never group exercises by display name. */
export function exerciseIndex(workouts) {
  const index = new Map();
  const seen = new Set();
  for (const workout of workouts) {
    if (workout.status !== "completed" || !Number.isFinite(day(workout.workout_date))) continue;
    for (const card of workout.workout_exercises || []) {
      if (!card.exercise_id || !readings(card).length) continue;
      const key = workout.id + ":" + card.exercise_id;
      if (workout.id && seen.has(key)) continue;
      seen.add(key);
      const id = card.exercise_id;
      if (!index.has(id)) index.set(id,{id,name:card.exercise_name || "Unnamed exercise",entries:[]});
      index.get(id).entries.push({workout,card,date:workout.workout_date,mode:card.tracking_mode || "standard"});
    }
  }
  return [...index.values()].sort((a,b) => a.name.localeCompare(b.name));
}

// 02. Keep full precision for trends. Match a converted two-decimal entry
// across units without pooling distinct loads recorded in the same unit.
export function readings(card, side = "both") {
  const mode = card.tracking_mode || "standard";
  const sides = ["shared","separate"].includes(mode) ? (side === "both" ? ["left","right"] : [side]) : ["single"];
  return (card.workout_sets || []).flatMap(set => sides.map(key => {
    const separate = mode === "separate";
    const raw = separate ? set[key + "_weight"] : set.weight;
    const unit = set.weight_unit || card.weight_unit || "kg";
    const fallback = separate ? set[key + "_weight_kg"] : set.weight_kg;
    const kg = valid(raw) ? +raw * (unit === "lbs" ? KG_PER_LB : 1) : valid(fallback) ? +fallback : null;
    const value = mode === "timed" ? set.duration_seconds : key === "single" ? set.reps : set[key + "_reps"];
    return {key,kg,shared:mode === "shared",unit:valid(raw) ? unit : "kg",value:Number.isInteger(+value) && +value > 0 ? +value : null};
  })).filter(r => r.kg != null && r.value != null);
}

export function equivalent(a,b) {
  if (a.kg === b.kg) return true;
  if (a.unit === b.unit || a.kg === 0 || b.kg === 0) return false;
  const kg = a.unit === "kg" ? a.kg : b.kg;
  const lbs = a.unit === "kg" ? b.kg : a.kg;
  return +kg.toFixed(2) === +lbs.toFixed(2) || +(kg/KG_PER_LB).toFixed(2) === +(lbs/KG_PER_LB).toFixed(2);
}

/** Select dates inclusively and keep incompatible modes in separate series. */
export function periodData(entries,mode,side,from,to) {
  const sessions = entries.filter(e => e.mode === mode && (!from || e.date >= from) && (!to || e.date <= to))
    .sort((a,b) => a.date.localeCompare(b.date) ||
      (a.workout.started_at || "").localeCompare(b.workout.started_at || "") ||
      (a.workout.id || "").localeCompare(b.workout.id || ""))
    .map(e => ({...e,rows:readings(e.card,side)})).filter(e => e.rows.length);
  const loads = [];
  for (const {rows} of sessions) for (const row of rows) {
    if (row.kg == null || row.value == null) continue;
    // A rounded conversion can match adjacent plate loads. Never pool two
    // distinct measurements from the same unit via a third observation.
    let match = loads.find(load => load.units[row.unit] === row.kg);
    if (!match) {
      const candidates = loads.filter(load => load.units[row.unit] == null && equivalent(row,load));
      if (candidates.length === 1) match = candidates[0];
    }
    if (!match) {
      match = {kg:row.kg,unit:row.unit,units:{}};
      loads.push(match);
    }
    match.units[row.unit] = row.kg;
    row.load = match.kg;
  }
  return {sessions,loads:loads.map(r => r.kg).sort((a,b) => a-b)};
}

// 03. Daily maxima and gaps. Differences require both observations in one session.
export function trends(sessions,load,today) {
  const dates = new Map();
  const differences = {};
  for (const {date,rows} of sessions) {
    const point = dates.get(date) || {date};
    const current = {};
    for (const {key,kg,shared,value,load:resistance} of rows) {
      const weight = (shared ? "single" : key) + "Weight";
      current[weight] = best([current[weight],kg]);
      point[weight] = best([point[weight],kg]);
      if (load != null && resistance === load) {
        current[key] = best([current[key],value]);
        point[key] = best([point[key],value]);
      }
    }
    for (const suffix of ["Weight",""]) {
      const left = current["left"+suffix], right = current["right"+suffix];
      if (left != null && right != null) differences[suffix || "reps"] = {date,value:left-right};
    }
    dates.set(date,point);
  }
  const points = [...dates.values()];
  const gaps = points.slice(1).map(({date},i) => ({date,previous:points[i].date,gap:day(date)-day(points[i].date)}));
  const values = gaps.map(g => g.gap);
  return {points,gaps,differences,
    average:values.length ? values.reduce((a,b) => a+b,0)/values.length : null,
    shortest:values.length ? Math.min(...values) : null,longest:best(values),
    since:points.length ? day(today)-day(points.at(-1).date) : null};
}

export function change(points,key) {
  const values = points.map(p => p[key]).filter(valid);
  const first = values[0], last = values.at(-1);
  const delta = values.length > 1 ? last-first : null;
  return {first,last,delta,percent:first && delta != null ? delta/first*100 : null};
}
