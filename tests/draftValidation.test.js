import test from "node:test";
import assert from "node:assert/strict";
import { fields, setIssues, switchMode, changeTrackingUnit, trackingPayload,
  restoreTrackingCard, copyTrackingRows } from "../src/utils/trackingModes.js";
import { displayMeasurement, formatDuration } from "../src/utils/exerciseWeights.js";
import { workoutVolume, getPreviousPerformance } from "../src/utils/workoutCalculations.js";
import { mergeDraft, sessionRequest } from "../src/utils/sessionV2.js";
import { startWorkout } from "../src/utils/workoutDates.js";

const workout = startWorkout("owner");
const makeCard = (mode, rows) => ({
  id:"card", name:"Hold", exercise_id:"hold", tracking_mode:mode, weight_unit:"lbs", rows,
});

for (const [mode, keys] of Object.entries(fields)) {
  test(mode + " drafts retain gaps, blanks and zeros across serialization, merge and cloud resume", () => {
    const card = makeCard(mode, [{id:"gap"}, {id:"zero", [keys[0]]:"0"},
      {id:"other", [keys[1]]:0}, {id:"unused"}]);
    const local = JSON.parse(JSON.stringify(card));
    const request = sessionRequest(workout, [local], false);
    const payload = request.p_exercises[0];
    assert.equal(payload.sets.length,3);
    assert.deepEqual(payload.sets.map(s=>s.set_number),[1,2,3]);
    assert.deepEqual(payload.sets.map(s=>s[keys[0]]),[null,0,null]);
    assert.deepEqual(payload.sets.map(s=>s[keys[1]]),[null,null,0]);
    const saved = {...payload,id:"dbCard",exercise_name:"Hold",
      workout_sets:payload.sets.map((s,i)=>({...s,id:"db"+i}))};
    const merged = mergeDraft(workout,[local],request,{
      user_id:"owner",id:workout.id,session_revision:1,status:"draft",
      last_request_id:request.p_context.request_id,workout_exercises:[saved],
    });
    assert.deepEqual(merged.cards[0].rows.map(r=>r.id),["gap","zero","other","unused"]);
    const cloud = restoreTrackingCard(saved);
    assert.deepEqual(trackingPayload(cloud,{draft:true}),trackingPayload(merged.cards[0],{draft:true}));
    assert.deepEqual(setIssues([cloud]).map(issue=>issue.index),[0,1,2]);
    assert.throws(()=>sessionRequest(workout,[cloud],true),/Hold - set 2/);
  });

  test(mode + " completion requires every measurement and ignores trailing placeholders", () => {
    const row = Object.fromEntries(keys.map(k=>[k,k.endsWith("weight") ? "0" : 1]));
    const card = makeCard(mode,[row,{},{}]);
    assert.deepEqual(setIssues([card]),[]);
    assert.equal(sessionRequest(workout,[card],true).p_exercises[0].sets.length,1);
    for (const key of keys) {
      const incomplete = makeCard(mode,[{...row,[key]:""}]);
      assert.deepEqual(setIssues([incomplete])[0].invalid,[key]);
      if (!key.endsWith("weight")) {
        assert.deepEqual(setIssues([makeCard(mode,[{...row,[key]:0}])])[0].invalid,[key]);
      }
    }
    const empty = makeCard(mode,[{},{}]);
    assert.deepEqual(setIssues([empty],false),[]);
    assert.match(setIssues([empty])[0].message,/No sets entered/);
    assert.equal(trackingPayload(empty,{draft:true}).sets.length,0);
    assert.match(setIssues([makeCard(mode,[{},row])],false)[0].message,/Skipped set/);
  });
}

test("time uses seconds, displays mm:ss and stays out of repetition volume", () => {
  assert.equal(formatDuration(null),"");
  assert.equal(formatDuration(0),"00:00");
  assert.equal(formatDuration(75),"01:15");
  const set = {tracking_mode:"timed",exercise_id:"hold",set_number:1,
    weight:25,weight_unit:"lbs",weight_kg:11.34,duration_seconds:75,id:"old",notes:"old"};
  assert.equal(displayMeasurement(set,"reps"),"01:15");
  assert.equal(workoutVolume([{...set,reps:75}]),0);
  const previous = getPreviousPerformance([{sets:[set],workout_date:"2026-01-01"}]).hold;
  assert.equal(previous.tracking_mode,"timed");
  const copied = copyTrackingRows(previous,"kg",[{notes:"today"}]);
  assert.deepEqual(copied,[{weight:"11.34",duration_seconds:75,notes:"today"}]);
  const card = makeCard("timed",[{weight:"25",duration_seconds:75}]);
  assert.equal(changeTrackingUnit(card,"kg").rows[0].weight,"11.34");
  assert.deepEqual(trackingPayload(card).sets,[{set_number:1,weight:25,duration_seconds:75}]);
  assert.throws(()=>switchMode(card,"standard"),/remove entered times/);
  assert.equal(switchMode(card,"standard","confirm").rows[0].reps,"");
  const standard = makeCard("standard",[{weight:"0",reps:"5"}]);
  assert.throws(()=>switchMode(standard,"timed"),/remove entered repetitions/);
  assert.equal(switchMode(standard,"timed","confirm").rows[0].duration_seconds,"");
});
