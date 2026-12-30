import test from "node:test";
import assert from "node:assert/strict";
import { trackingPreference, changeTrackingUnit, switchMode, trackingPayload, copyTrackingRows } from "../src/utils/trackingModes.js";
import { KG_PER_LB } from "../src/utils/exerciseWeights.js";
import { normalizeWorkoutHistory } from "../src/utils/workoutHistory.js";
import { getPreviousPerformance, personalRecords, workoutVolume } from "../src/utils/workoutCalculations.js";

const standard = { exercise_id: "curl", weight_unit: "lbs",
  rows: [{weight:"25", reps:"12"}, {}, {}] };
const shared = { ...standard, tracking_mode: "shared",
  rows: [{weight:"25", left_reps:"12", right_reps:"10"}] };
const separate = { ...standard, tracking_mode: "separate",
  rows: [{left_weight:"25", left_reps:"12", right_weight:"30", right_reps:"10"}] };

test("switches preserve reps, require explicit choices and leave originals intact", () => {
  assert.throws(() => switchMode(standard, "shared"), /Choose/);
  assert.equal(switchMode(standard, "shared", "left").rows[0].right_reps, "");
  const split = switchMode(shared, "separate");
  assert.deepEqual(split.rows[0], {...separate.rows[0], right_weight:"25"});
  assert.deepEqual(switchMode(split, "shared").rows, shared.rows);
  assert.throws(() => switchMode(separate, "shared"), /Choose/);
  assert.equal(switchMode(separate, "shared", "right").rows[0].weight, "30");
  assert.throws(() => switchMode(shared, "standard"), /Choose/);
  assert.deepEqual(switchMode(separate, "standard", "right").rows, [{weight:"30", reps:"10"}]);
  assert.equal(separate.rows[0].left_weight, "25");
});

for (const [card, volume] of [[standard,300],[shared,550],[separate,600]]) {
  test((card.tracking_mode || "standard") + " copy keeps only today's notes and excludes historical identities", () => {
    const previous = {
      ...card, workout_notes:"old workout", exercise_notes:"old exercise", workout_date:"2026-01-01",
      sets:[{...card.rows[0], id:"old", set_number:4, notes:"old set", created_at:"2026-01-01",
        duration_seconds:30, distance_km:0}],
    };
    const current = [{id:"local", cloud_id:"saved", notes:"today"}];
    const measurements = {...card.rows[0], duration_seconds:30, distance_km:0};
    assert.deepEqual(copyTrackingRows(previous, "lbs"), [measurements]);
    assert.deepEqual(copyTrackingRows(previous, "lbs", current), [{...measurements, notes:"today"}]);
    assert.throws(() => copyTrackingRows(previous, "lbs", [{}, ...current]), /discard today's note on set 2/);
    assert.equal(previous.sets[0].notes, "old set");
    assert.equal(current[0].notes, "today");
  });

  test((card.tracking_mode || "standard") + " draft JSON, proposed payload, volume, history and copy", () => {
    const payload = trackingPayload(JSON.parse(JSON.stringify(card)));
    const workout_sets = payload.sets.map(set => {
      const row = {...set, weight_unit: payload.weight_unit};
      for (const key of ["weight", "left_weight", "right_weight"]) {
        if (set[key] != null) row[key + "_kg"] = set[key] * KG_PER_LB;
      }
      return row;
    });
    const [workout] = normalizeWorkoutHistory([{workout_date:"2026-01-01",
      workout_exercises:[{...payload, exercise_name:"Curl", workout_sets}]}]);
    assert.equal(workout.sets.length, 1);
    assert.ok(Math.abs(workoutVolume(workout.sets) - volume * KG_PER_LB) < 1e-9);
    const previous = getPreviousPerformance([workout]).curl;
    assert.equal(previous.tracking_mode, payload.tracking_mode);
    assert.deepEqual(copyTrackingRows(previous, "lbs"), [card.rows[0]]);
    const kg = copyTrackingRows(previous, "kg")[0];
    if (card === separate) {
      assert.equal(kg.left_weight, "11.34");
      assert.equal(kg.right_weight, "13.61");
    } else assert.equal(kg.weight, "11.34");
  });
}

test("independent records preserve standard, zero and unknown side history", () => {
  const sets = [
    {exercise_id:"curl", exercise_name:"Curl", weight_kg:30},
    {exercise_id:"curl", exercise_name:"Curl", tracking_mode:"shared", weight_kg:10, left_reps:3},
    {exercise_id:"curl", exercise_name:"Curl", tracking_mode:"separate", left_weight_kg:8, right_weight_kg:0}
  ];
  assert.deepEqual(Object.fromEntries(personalRecords(sets).map(r => [r.name, r.kg])), {Curl:30, "Curl (left)":10, "Curl (right)":0});
  assert.equal(workoutVolume(sets), 30);
  assert.equal(copyTrackingRows({tracking_mode:"shared",sets:[sets[1]]},"kg")[0].right_reps, "");
});

test("invalid loads or reps fail, partial zero-load rows survive", () => {
  for (const row of [{left_weight:"-1"}, {right_reps:"1.5"}, {left_reps:"0"}]) {
    assert.throws(() => trackingPayload({...separate, rows:[row]}), /Invalid/);
  }
  const [set] = trackingPayload({...shared,rows:[{weight:"0", left_reps:"3"}]}).sets;
  assert.equal(set.weight, 0);
  assert.equal(set.right_reps, null);
});

test("unit changes retain both side loads across repeated toggles", () => {
  let card = separate;
  for (let i = 0; i < 20; i++) {
    const kg = changeTrackingUnit(card, "kg");
    assert.equal(Number(kg.rows[0].left_weight).toFixed(2), "11.34");
    assert.equal(Number(kg.rows[0].right_weight).toFixed(2), "13.61");
    card = changeTrackingUnit(kg, "lbs");
  }
  assert.deepEqual(card.rows, separate.rows);
  assert.equal(changeTrackingUnit(shared, "kg").rows[0].weight, "11.33980925");
});

test("mode preference follows latest persisted card for the account and exercise", () => {
  const card = { exercise_id:"a", user_id:"u", weight_unit:"kg", tracking_mode:"shared",
    created_at:"2026-01-02T00:00Z" };
  const saved = [card, {...card, tracking_mode:"standard", created_at:"2026-01-01T00:00Z"},
    {...card, user_id:"other", tracking_mode:"separate", created_at:"2026-01-03T00:00Z"}];
  assert.deepEqual(trackingPreference(saved,"u","a"), {weight_unit:"kg", tracking_mode:"shared"});
  assert.deepEqual(trackingPreference(saved,"u","b"), {weight_unit:"lbs", tracking_mode:"standard"});
});

test("readers retain side-specific zero, unknown and normalized values without inventing loads", async () => {
  const { displayMeasurement } = await import("../src/utils/exerciseWeights.js");
  const { restoreTrackingCard } = await import("../src/utils/trackingModes.js");
  const set = {id:"set",set_number:3,tracking_mode:"separate",weight_unit:"lbs",
    left_weight:0,right_weight:30,left_reps:null,right_reps:10,notes:"original",duration_seconds:30};
  assert.equal(displayMeasurement(set,"weight"),"L 0 lbs / R 30 lbs");
  assert.equal(displayMeasurement(set,"reps"),"L \u2014 / R 10");
  assert.equal(displayMeasurement({...set,tracking_mode:"shared",weight:25},"weight"),"25 lbs");
  const restored = restoreTrackingCard({id:"card",exercise_id:"a",exercise_name:"Historical",
    notes:"retain",tracking_mode:"separate",weight_unit:"lbs",workout_sets:[set]});
  assert.equal(restored.rows[0].left_reps,"");
  const payload = trackingPayload(restored);
  assert.equal(payload.notes,"retain");
  assert.deepEqual(payload.sets[0],{id:"set",set_number:3,notes:"original",duration_seconds:30,
    left_weight:0,right_weight:30,left_reps:null,right_reps:10});
});
