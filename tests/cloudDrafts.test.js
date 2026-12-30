/** Cloud management safety checks without live database access. */
import test from "node:test";
import assert from "node:assert/strict";
import { loadDraft, removeDraft } from "../src/utils/cloudDrafts.js";
import { pendingKey } from "../src/utils/sessionV2.js";

const draft = Object.freeze({id:"d",user_id:"a",session_revision:3,name:"Legs",workout_date:"2026-12-20",status:"draft"});
const yes = () => true;
function storage(id) {
  const items = new Map([
    ["ironlog-active-workout:a",JSON.stringify({owner_user_id:"a",cloud_id:id})],
    ["ironlog-workout-draft:a","sets"],[pendingKey("a","d"),"pending"],
    [pendingKey("b","d"),"other account"],[pendingKey("a","z"),"other workout"]
  ]);
  return {items,getItem:key=>items.get(key),removeItem:key=>items.delete(key)};
}

test("Preview reads once and rejects stale, completed or foreign results",async()=>{
  assert.equal(await loadDraft(draft,"a",async id=>({data:id===draft.id && draft})),draft);
  for(const diff of [{status:"completed"},{session_revision:4},{user_id:"b"}]) {
    await assert.rejects(loadDraft(draft,"a",async()=>({data:{...draft,...diff}})));
  }
});

test("Cancelled, unauthorized and rejected deletes leave recovery intact",async()=>{
  const local = storage("d");
  const before = new Map(local.items);
  const never = () => assert.fail("unexpected RPC");
  assert.equal(await removeDraft(draft,"a",msg=>{
    assert.match(msg,/Legs.*recorded sets/);
    return false;
  },never,local),false);
  await assert.rejects(removeDraft(draft,"b",yes,never,local),/unavailable/);
  for(const result of [{error:{message:"stale revision"}},{data:"wrong"}]) {
    await assert.rejects(removeDraft(draft,"a",yes,async()=>result,local),/unconfirmed/);
  }
  assert.deepEqual(local.items,before);
});

test("Only acknowledged matching IDs clear the owned active workout and retries",async()=>{
  for(const id of ["d","z"]) {
    const local = storage(id);
    await removeDraft(draft,"a",yes,async item=>{
      assert.equal(item.session_revision,3);
      return {data:item.id};
    },local);
    assert.equal(local.items.has("ironlog-workout-draft:a"),id!=="d");
    assert.equal(local.items.has("ironlog-active-workout:a"),id!=="d");
    assert.equal(local.items.has(pendingKey("a","d")),false);
    assert.ok(local.items.has(pendingKey("b","d")));
    assert.ok(local.items.has(pendingKey("a","z")));
  }
});
