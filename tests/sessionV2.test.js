import test from "node:test";
import assert from "node:assert/strict";
import { sessionRequest, reconcileRequest, confirmsRequest, savePending } from "../src/utils/sessionV2.js";
import { startWorkout, recoverCloudWorkout } from "../src/utils/workoutDates.js";

const workout = {...startWorkout("u"), source_plan_id:"plan", rotation_id:"rotation",
  rotation_step_id:"step", rotation_position:0, rotation_revision:3};
const cards = [{exercise_id:"curl",weight_unit:"lbs",tracking_mode:"shared",
  rows:[{weight:"25",left_reps:"12",right_reps:"10"}]}];

test("lost insert and completion acknowledgements use durable session and request IDs", () => {
  const first = JSON.parse(JSON.stringify(sessionRequest(workout, cards, false)));
  assert.equal(first.p_context.session_id, workout.id);
  assert.equal(first.p_exercises[0].sets[0].right_reps, 10);
  assert.equal(reconcileRequest(first,{data:null},"u"), "retry");
  const cloud = {...workout, user_id:"u", status:"draft", session_revision:1,
    last_request_id:first.p_context.request_id};
  assert.equal(reconcileRequest(first,{data:cloud},"u"), "retry");
  assert.equal(reconcileRequest(first,{data:cloud},"other"), "conflict");
  const restored = recoverCloudWorkout(cloud, null, "u");
  const next = sessionRequest(restored,cards,true);
  assert.equal(next.p_workout_id, workout.id);
  assert.equal(next.p_context.started_at, workout.started_at);
  assert.equal(next.p_context.source_plan_id, "plan");
  assert.equal(next.p_context.rotation_revision, 3);
  assert.equal(next.p_context.rotation_position, 0);
  assert.equal(reconcileRequest(next,{data:cloud},"u"), "retry");
  const final = {...cloud, status:"completed",session_revision:2,last_request_id:next.p_context.request_id};
  assert.equal(reconcileRequest(next,{data:final},"u"), "retry");
  assert.equal(reconcileRequest(first,{data:final},"u"), "conflict");
  assert.equal(reconcileRequest(sessionRequest(restored,cards,true),{data:final},"u"), "conflict");
});

test("legacy adoption never invents start, rotation or plan metadata", () => {
  const restored = recoverCloudWorkout({id:"a",name:"A",workout_date:"2026-02-01"},null,"u");
  assert.throws(() => sessionRequest(restored,cards,true), /revision/);
  const {p_context} = sessionRequest({...restored,session_revision:0},cards,true);
  for (const key of ["started_at","source_plan_id","rotation_id","rotation_revision"]) {
    assert.equal(p_context[key],null);
  }
});

test("full acknowledgement rejects altered payload, reused UUID and revision changes", () => {
  const request = sessionRequest(workout,cards,false);
  const ack = {data:{id:workout.id, status:"draft", revision:1, request}};
  assert.equal(confirmsRequest(request,ack),true);
  assert.equal(confirmsRequest(request,{data:{...ack.data,request:undefined}}),false);
  for (const rev of [0,1,2]) {
    const edited = structuredClone(request);
    edited.p_context.revision = rev;
    edited.p_exercises[0].sets[0].left_reps = 14;
    assert.equal(confirmsRequest(edited,{data:{...ack.data,revision:rev+1}}),false);
    const read = {data:{user_id:"u", id:workout.id, status:"draft", session_revision:1,
      last_request_id:request.p_context.request_id}};
    assert.equal(reconcileRequest(edited,read,"u"),rev === 0 ? "retry" : "conflict");
  }
  for (const changed of [{p_notes:"edit"},{p_name:"edit"},{p_workout_date:"2001-01-01"},
      {p_context:{...request.p_context,removed_set_ids:["x"]}}]) {
    assert.equal(confirmsRequest({...request,...changed},ack),false);
  }
});

test("pending save survives lost response, read failures, ambiguous replies and local edits",async()=>{
  const cache = new Map();
  const request = sessionRequest(workout,cards,true);
  const input = {request,userId:"u",storage:{getItem:k=>cache.get(k),setItem:(k,v)=>cache.set(k,v)},
    send:async()=>{throw Error("lost")}};
  assert.equal((await savePending(input)).status,"pending");
  const original = [...cache.values()][0];
  for (const read of [async()=>{throw Error("timeout")},async()=>({error:Error("read"),data:null})]) {
    assert.equal((await savePending({...input,read})).status,"pending");
  }
  const edited = {...request,p_notes:"unsaved edits"};
  assert.equal((await savePending({...input,request:edited})).status,"conflict");
  assert.equal([...cache.values()][0],original);
  input.read = async()=>({data:{user_id:"u",id:workout.id,session_revision:1,
    status:"completed",last_request_id:request.p_context.request_id}});
  const respond = echoed => async()=>({data:{id:workout.id, revision:1,status:"completed",request:echoed}});
  assert.equal((await savePending({...input,send:respond(edited)})).status,"pending");
  assert.equal((await savePending({...input,send:respond(request)})).status,"acknowledged");
  assert.equal([...cache.values()][0],original);
});

test("snapshot includes intentional removals and preserves child identities, notes, zero and duration",()=>{
  const request = sessionRequest({...workout,removed_card_ids:["a"],removed_set_ids:["b"]},[
    {exercise_id:"curl",notes:"keep",rows:[{cloud_id:"s",set_number:4,weight:"0",
      reps:"",duration_seconds:10,distance_km:0,notes:"slow"}]}],false);
  assert.equal(request.p_context.snapshot,"complete-v2");
  assert.deepEqual(request.p_context.removed_card_ids,["a"]);
  assert.deepEqual(request.p_context.removed_set_ids,["b"]);
  assert.equal(request.p_exercises[0].notes,"keep");
  assert.deepEqual(request.p_exercises[0].sets,[{id:"s",set_number:4,weight:0,reps:null,
    duration_seconds:10,distance_km:0,notes:"slow"}]);
});

test("server-managed rotation cannot enter legacy advancement or retry", async () => {
  const { usesLegacyRotation } = await import("../src/utils/workoutDates.js");
  assert.equal(usesLegacyRotation({rotation_id:"r"}),true);
  assert.equal(usesLegacyRotation({save_version:1,rotationId:"r"}),true);
  assert.equal(usesLegacyRotation({save_version:2,rotationId:"r"}),false);
  assert.equal(usesLegacyRotation({last_request_id:"saved"}),false);
  assert.equal(usesLegacyRotation(sessionRequest(workout,cards,true)),false);
});

test("pending requests are account scoped and failed storage prevents transmission", async () => {
  let sends = 0;
  const input = {request:sessionRequest(workout,cards,false),userId:"other",
    send:async()=>{sends++},storage:{getItem:()=>null,setItem:()=>{throw Error("storage")}}};
  assert.equal((await savePending(input)).status,"conflict");
  await assert.rejects(savePending({...input,userId:"u"}), /storage/);
  assert.equal(sends,0);
});
