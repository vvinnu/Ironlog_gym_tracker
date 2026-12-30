import test from "node:test";
import assert from "node:assert/strict";
import { convertWeight, DEFAULT_EXERCISE_UNIT } from "../src/utils/exerciseWeights.js";
import { getPreviousPerformance, workoutVolume, personalRecords } from "../src/utils/workoutCalculations.js";
import { normalizeWorkoutHistory } from "../src/utils/workoutHistory.js";

test("exercise units default to lbs and preserve blanks and zero", () => {
  assert.equal(DEFAULT_EXERCISE_UNIT, "lbs");
  assert.equal(convertWeight("25", "lbs", "kg"), "11.34");
  assert.equal(convertWeight(10, "kg", "lbs"), "22.05");
  assert.equal(convertWeight("", "lbs", "kg"), "");
  assert.equal(convertWeight(0, "kg", "lbs"), "0");
});

const sets = [10, 15, 0, null].map((weight_kg, i) => ({
  set_number: i + 1, weight_kg, reps: 3, exercise_id: "a", exercise_name: "Press"
}));

test("volume uses normalized kg and counts zero and missing loads as zero", () => {
  assert.equal(workoutVolume(sets), 75);
  assert.equal(workoutVolume([]), 0);
});

test("records select peak load per exercise", () => {
  const records = personalRecords([...sets, {exercise_name: "Row", weight_kg: 8}]);
  assert.deepEqual(records.map(r => [r.name, r.kg]), [["Press", 15], ["Row", 8]]);
});

test("previous sets use workout date then completion time and exercise ID", () => {
  const latest = { workout_date: "2026-01-01", completed_at: "2026-01-02T10:00Z", sets: [...sets].reverse() };
  const previous = getPreviousPerformance([
    { ...latest, workout_date: "2025-12-31", completed_at: "2026-01-03T10:00Z", sets: [sets[0]] },
    { ...latest, completed_at: "2026-01-02T09:00Z", sets: [sets[1]] },
    latest
  ]);
  assert.deepEqual(previous.a.sets.map(s => s.set_number), [1, 2, 3, 4]);
  assert.equal(latest.sets[0].set_number, 4);
});

test("history preserves stored dates, exercise IDs and set counts", () => {
  const [row] = normalizeWorkoutHistory([{ workout_date: "2024-02-29",
    workout_exercises: [{exercise_id: "a", exercise_name: "Press", workout_sets: sets}] }]);
  assert.equal(row.workout_date, "2024-02-29");
  assert.equal(row.sets.length, 4);
  assert.equal(row.sets[0].exercise_id, "a");
});

test("same names stay distinct and renamed exercises keep the winning snapshot", () => {
  const records = personalRecords([
    {exercise_id:"a", exercise_name:"Press", weight_kg:20},
    {exercise_id:"b", exercise_name:"Press", weight_kg:40},
    {exercise_id:"a", exercise_name:"New name", weight_kg:10}
  ]);
  assert.deepEqual(records.map(r => [r.name,r.kg]), [["Press",20],["Press",40]]);
  assert.notEqual(records[0].key, records[1].key);
});

test("deleted exercises use card snapshots and anonymous rows remain isolated", () => {
  const [row] = normalizeWorkoutHistory([{workout_exercises:[
    {id:"old", exercise_name:"Curl", workout_sets:[{weight_kg:1},{weight_kg:5}]},
    {id:"other", exercise_name:"Curl", workout_sets:[{weight_kg:3}]}
  ]}]);
  assert.deepEqual(personalRecords([...row.sets, {weight_kg:1}, {weight_kg:2}]).map(r=>r.kg), [5,3,1,2]);
});
