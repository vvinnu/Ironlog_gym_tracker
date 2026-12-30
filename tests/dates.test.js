import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { startWorkout, originalDate, recentWorkoutCount, recoverCloudWorkout, confirmMissingDate, recoverMissingDate } from "../src/utils/workoutDates.js";

process.env.TZ = "America/Toronto";

test("midnight, refresh, discard and new planned start use distinct local dates", () => {
  const draft = startWorkout("user", new Date("2026-01-01T04:59Z"));
  assert.equal(draft.workout_date, "2025-12-31");
  assert.equal(draft.started_at, "2026-01-01T04:59:00.000Z");
  const next = { ...startWorkout("user", new Date("2026-01-01T05:01Z")), name: "Plan" };
  assert.equal(next.workout_date, "2026-01-01");
  assert.notEqual(next.id, draft.id);
  assert.equal(originalDate(JSON.parse(JSON.stringify(draft))), "2025-12-31");
});

test("legacy dates prefer stored day and never use save time as start", () => {
  const started_at = "2026-01-01T04:59:00Z";
  assert.equal(originalDate({ started_at }), "2025-12-31");
  assert.equal(originalDate({ started_at: "2026-01-01T01:00:00+09:00" }), "2026-01-01");
  assert.equal(originalDate({ started_at, workout_date: "2024-02-29" }), "2024-02-29");
  assert.equal(originalDate({ workout_date: "2025-02-29", created_at: started_at }), "");
});

test("rolling week counts seven calendar dates across daylight saving", () => {
  const rows = [1, 2, 8, 9].map(day => ({workout_date: "2026-03-0" + day}));
  assert.equal(recentWorkoutCount(rows, new Date("2026-03-08T08:00:00")), 2);
});

test("mocked exercise save, cloud recovery, failure and retry preserve RPC date and ID", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-01-01T04:59Z") });
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier !== "../supabase") return next(specifier, context);
      return {shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(
        "export const supabase = {rpc: (name, args) => globalThis.mockSave(name, args)}"
      )};
    }
  });
  try {
    const { saveWorkoutSession } = await import("../src/services/workoutService.js");
    const calls = [];
    globalThis.mockSave = (name, args) => {
      assert.equal(name, "ironlog_save_session");
      calls.push(args);
      if (calls.length === 2) throw new Error("network");
      return {data: "11000000-0000-4000-8000-000000000001"};
    };
    const draft = startWorkout("user");
    const {data} = await saveWorkoutSession(draft, []);
    const local = JSON.parse(JSON.stringify({...draft, cloud_id:data}));
    t.mock.timers.tick(3 * 86400000);
    assert.equal(startWorkout("user").workout_date, "2026-01-03");
    const recovered = recoverCloudWorkout({id:data, name:"Plan", workout_date:calls[0].p_workout_date},local,"user");
    assert.equal(recovered.started_at, draft.started_at);
    const cards = [{exercise_id:"a", weight_unit:"lbs", sets:[{set_number:1, weight:25, reps:12}]}];
    await assert.rejects(saveWorkoutSession(recovered, cards, true), /network/);
    await saveWorkoutSession(recovered, cards, true);
    assert.deepEqual(calls.map(c => [c.p_workout_date, c.p_workout_id, c.p_complete]), [
      ["2025-12-31", null, false], ["2025-12-31", "11000000-0000-4000-8000-000000000001", true], ["2025-12-31", "11000000-0000-4000-8000-000000000001", true]
    ]);
    assert.deepEqual(calls[2].p_exercises, cards);
    for (const data of [null, "", "wrong-session", {id:"11000000-0000-4000-8000-000000000001"}]) {
      globalThis.mockSave = () => ({data});
      await assert.rejects(saveWorkoutSession(recovered, cards, true), /unknown/);
    }
    await assert.rejects(saveWorkoutSession({...recovered,last_request_id:"v2"},cards,true), /updated editor/);
    await assert.rejects(saveWorkoutSession(recovered,[{tracking_mode:"shared"}],true), /updated editor/);
    await assert.rejects(saveWorkoutSession({name:"Unknown"}, []), /unknown/);
  } finally {
    hooks.deregister();
    delete globalThis.mockSave;
  }
});

test("cloud resume retains start and rotation only for the same account and draft", () => {
  const cloud = {id:"a", workout_date:"2026-01-01", name:"Plan"};
  const local = {...startWorkout("user", new Date("2026-01-01T04:59Z")),
    cloud_id:"a", rotation_id:"r", rotation_position:2, rotation_step_id:"s"};
  const restored = recoverCloudWorkout(cloud, local, "user");
  assert.equal(restored.started_at, local.started_at);
  const again = recoverCloudWorkout(cloud, restored, "user");
  assert.equal(restored.id, again.id);
  assert.notEqual(restored.editor_id, again.editor_id);
  assert.equal(restored.rotation_step_id, "s");
  assert.equal(restored.workout_date, "2025-12-31");
  for (const other of [null, {...local, owner_user_id:"other"}, {...local, cloud_id:"b"}]) {
    const recovered = recoverCloudWorkout(cloud, other, "user");
    assert.equal(recovered.workout_date, cloud.workout_date);
    assert.equal(recovered.rotation_id, undefined);
  }
});

test("undated drafts keep all entries until explicit valid confirmation", () => {
  const draft = {workout_date:"2025-02-29", sets:[{weight:25, reps:12}], notes:"keep"};
  const now = new Date("2026-03-01T12:00Z");
  for (const value of ["", "2025-02-29", "2026-03-02"]) {
    assert.equal(confirmMissingDate(draft, value, now), draft);
  }
  const fixed = confirmMissingDate(draft, "2024-02-29", now);
  assert.deepEqual(fixed, {...draft, workout_date:"2024-02-29"});
  assert.equal(confirmMissingDate(fixed, "2026-01-01", now), fixed);
});

test("matching cloud date restores missing local date without replacing edited sets", () => {
  const draft = {owner_user_id:"u",cloud_id:"x", sets:[{reps:7}]};
  const cloud = [{id:"x", workout_date:"2025-04-01", sets:[]}];
  assert.equal(recoverMissingDate(draft,cloud,"other"),draft);
  assert.equal(recoverMissingDate(draft,[],"u"),draft);
  assert.deepEqual(recoverMissingDate(draft,cloud,"u"),{...draft,workout_date:"2025-04-01"});
});
