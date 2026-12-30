import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { startWorkout } from "../src/utils/workoutDates.js";
import { adoptLegacy, pendingKey, SESSION_V2 } from "../src/utils/sessionV2.js";

// 01. Mock only the transport. Exercise the same storage boundary as the app.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier !== "./workoutService.js") return next(specifier, context);
    return { shortCircuit:true, url:"data:text/javascript," + encodeURIComponent(
      "export const readSession = id => globalThis.read(id), sendSession = body => globalThis.send(body)"
    ) };
  },
});
const { persistVersioned } = await import("../src/services/sessionRecovery.js");
hooks.deregister();

const workout = startWorkout("a");
const cards = [{id:"local", exercise_id:"curl", weight_unit:"lbs", tracking_mode:"standard",
  target_sets:2, rows:[{id:"row",weight:"0",reps:"4"},{id:"blank",weight:"",reps:""}]}];
const key = pendingKey("a", workout.id);
const draft = "ironlog-workout-draft:a";
const metadata = "ironlog-active-workout:a";

function fixture(t) {
  const map = new Map([[draft,JSON.stringify(cards)],[metadata,JSON.stringify(workout)]]);
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis,"localStorage",{configurable:true, value:{
    getItem:k=>map.get(k) ?? null, setItem:(k,v)=>map.set(k,v), removeItem:k=>map.delete(k),
  }});
  t.after(() => {
    delete globalThis.send;
    delete globalThis.read;
    if (original) Object.defineProperty(globalThis,"localStorage",original);
    else delete globalThis.localStorage;
  });
  return map;
}

test("verified production release uses versioned saves", () => assert.equal(SESSION_V2,true));

test("lost response, exact replay, assigned identities, explicit removal and completion", async t => {
  const map = fixture(t);
  let cloud;
  let first;
  globalThis.read = async () => ({data:cloud});
  globalThis.send = async request => {
    assert.deepEqual(JSON.parse(map.get(key)), request);
    const context = request.p_context;
    const card = request.p_exercises[0];
    cloud = {user_id:"a", id:workout.id, session_revision:context.revision+1,
      last_request_id:context.request_id, status:request.p_complete ? "completed" : "draft",
      workout_exercises:[{...card,id:"card",exercise_name:"Curl",
        workout_sets:card.sets.map(set=>({...set,id:"set"}))}]};
    if (!first) {
      first = request;
      throw Error("lost");
    }
    if (!request.p_complete) assert.deepEqual(request,first);
    else {
      assert.equal(context.revision,1);
      assert.deepEqual(context.removed_set_ids,["set"]);
      assert.equal(request.p_workout_id, workout.id);
    }
    return {data:{id:workout.id, status:cloud.status, revision:cloud.session_revision, request}};
  };
  await assert.rejects(persistVersioned(workout,cards,false,false,()=>true),/unconfirmed/);
  const {merged} = await persistVersioned(workout,cards,false,true,()=>true);
  assert.equal(map.has(key),false);
  assert.deepEqual(JSON.parse(map.get(metadata)),merged.workout);
  assert.equal(merged.cards[0].target_sets,2);
  assert.equal(merged.cards[0].rows[0].cloud_id,"set");
  assert.equal(merged.cards[0].rows[1].id,"blank");
  merged.workout.removed_set_ids = ["set"];
  merged.cards[0].rows = [{id:"new",weight:"15",reps:"6"}];
  map.set(metadata,JSON.stringify(merged.workout));
  map.set(draft,JSON.stringify(merged.cards));
  await persistVersioned(merged.workout,merged.cards,true,false,()=>true);
  assert.equal(map.size,0);
});

test("concurrent local edits and account switches prevent retirement", async t => {
  const map = fixture(t);
  globalThis.send = async request => {
    map.set(draft,"[]");
    return {data:{id:workout.id, status:"completed",revision:1,request}};
  };
  await assert.rejects(persistVersioned(workout,cards,true,false,()=>true),/changed/);
  assert.ok(map.has(key));
  assert.equal(map.get(draft),"[]");
  await assert.rejects(persistVersioned(workout,[],true,true,()=>true),/differ/);
  map.set(draft,JSON.stringify(cards));
  map.delete(key);
  await assert.rejects(persistVersioned(workout,cards,true,false,()=>false),/changed/);
  assert.equal(map.has(key),false);
});

test("legacy adoption matches owned revision zero without inventing removals", () => {
  const local = {...workout,cloud_id:"cloud"};
  const cloud = {id:"cloud",user_id:"a",session_revision:0,status:"draft",workout_date:workout.workout_date,
    workout_exercises:[{id:"c",exercise_id:"curl",workout_sets:[{set_number:1,id:"s"}]}]};
  const adopted = adoptLegacy(local,cards,cloud);
  assert.equal(adopted.cards[0].rows[0].cloud_id,"s");
  assert.equal(adopted.workout.start_source,"matching-local-draft");
  assert.equal(cards[0].cloud_id,undefined);
  assert.throws(()=>adoptLegacy(local,[],cloud),/missing/);
  for (const change of [{user_id:"b"},{session_revision:1},{status:"completed"},{last_request_id:"x"}]) {
    assert.throws(()=>adoptLegacy(local,cards,{...cloud,...change}),/changed/);
  }
});
