/** Weight graph, resistance changes and visible volume scaling. */
import test from "node:test";
import assert from "node:assert/strict";
import { weightTrend,volumeBars } from "../src/utils/weightTrends.js";
import { change } from "../src/utils/exerciseProgress.js";

test("Bodyweight uses chronological dated slots, preserves decimals and omits missing slots",()=>{
  const slot = (n,weight_kg,check_in_type="morning") => ({measurement_date:"2026-12-0"+n,weight_kg,check_in_type});
  const data = [slot(3,72.1234),slot(2,null),slot(2,74,"bedtime"),slot(1,73),slot(4,0),slot(5,-1)];
  assert.deepEqual(weightTrend(data,"kg","both"),[
    {date:"2026-12-01",morning:73},{date:"2026-12-02",bedtime:74},{date:"2026-12-03",morning:72.1234}
  ]);
  const pm=weightTrend(data,"lbs","bedtime");
  assert.equal(pm.length,1);
  assert.equal(+pm[0].bedtime.toFixed(2),163.14);
  assert.equal(weightTrend(data,"kg","morning").length,2);
  assert.deepEqual(weightTrend([],"kg","both"),[]);
});

test("Visible bars use the peak, excluding old sessions and missing readings",()=>{
  const sessions=[5,10,0,null,-2,undefined,3,1,100].map(weight_kg=>({sets:[{weight_kg,reps:2}]}));
  assert.deepEqual(volumeBars(sessions).map(r=>r.percent),[50,100,0,null,null,null,30,10]);
  assert.equal(volumeBars([sessions[2]])[0].percent,null);
  assert.equal(volumeBars([{sets:[{tracking_mode:"timed",weight_kg:10,duration_seconds:35}]}])[0].volume,null);
});

test("Weight changes retain loss, zero and undefined percentage distinctions",()=>{
  const percent = (...values)=>change(values.map(weight=>({weight})),"weight").percent;
  assert.equal(percent(10,8),-20);
  assert.equal(percent(10,10),0);
  assert.equal(percent(0,10),null);
  assert.equal(percent(8),null);
});
