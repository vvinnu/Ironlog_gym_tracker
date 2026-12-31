/** Factual session and calendar insights, without a database. */
import test from "node:test";
import assert from "node:assert/strict";
import { exerciseIndex,periodData,trends } from "../src/utils/exerciseProgress.js";
import { bestSet,bounds,comparison,highlights,monthDays,paired,records } from "../src/utils/progressInsights.js";
import { rollingWeights } from "../src/utils/weightTrends.js";

const set=(weight,reps)=>({weight,reps});
function session(id,date,sets,mode="standard") {
  return {id,workout_date:date,status:"completed",workout_exercises:[{
    exercise_id:"test",exercise_name:"Carry",tracking_mode:mode,weight_unit:"kg",workout_sets:sets
  }]};
}
const first="2024-02-15",next="2024-03-10",last="2024-03-11";
const results=(list,from=next)=>highlights(exerciseIndex(list),{},from,last);

test("Empty cards, missing readings, drafts and duplicate snapshots never add training days",()=>{
  const good=session("a",last,[set(0,3)]);
  const list=[session("b",first,[]),session("c",next,[set(null,5),set(10,0)]),
    {...good,id:"draft",status:"draft"},good,good,session("d",last,[set(5,2)])];
  const {entries}=exerciseIndex(list)[0];
  assert.equal(entries.length,2);
  assert.deepEqual(trends(periodData(entries,"standard","both").sessions,null,last).gaps,[]);
  assert.equal(results(list).dates,1);
  assert.equal(results(list).sessions,2);
  assert.equal(exerciseIndex([session("e",last,[])]).length,0);
  assert.deepEqual(results([]).items,[]);
});

test("Lifetime PR, matched record and prior session use earlier dates outside the range",()=>{
  const base=[session("a",first,[set(50,4)]),session("b",next,[set(40,5)])];
  const title=kg=>results([...base,session("c",last,[set(kg,3)])]).items[0].title;
  assert.equal(title(45),"Up since previous session");
  assert.equal(title(50),"Lifetime record matched");
  assert.equal(title(55),"New lifetime record");
  assert.equal(results(base).items.length,0);
  assert.equal(results([base[0]],first).items.length,0);
  assert.match(comparison(8,8,String),/Unchanged/);
  assert.match(comparison(null,8,String),/another/i);
});

test("Best sets keep paired measurements. Conversions do not create a new record",()=>{
  const list=[session("a",first,[set(10,4),set(5,25)]),
    session("b",last,[{weight:22.05,weight_unit:"lbs",reps:7}])];
  const {sessions}=periodData(exerciseIndex(list)[0].entries,"standard","both");
  assert.equal(bestSet(sessions[0].rows).value,4);
  assert.equal(records(sessions,null)[1].status,"Matched");
  const {items}=results(list);
  assert.ok(!items.some(i=>i.title==="New lifetime record"));
  assert.match(items.find(i=>i.title==="More reps").text,/4 reps → 7 reps/);
});

test("Timed zero-weight sessions stay separate from reps and positive loads",()=>{
  const timed=(id,date,weight,duration_seconds)=>session(id,date,[{weight,duration_seconds}],"timed");
  const list=[session("a",first,[set(0,4)]),timed("b",next,0,60),timed("c",last,0,91)];
  assert.match(results(list).items[0].text,/01:00 → 01:31/);
  assert.equal(results([list[0],list[2]]).items.length,0);
  assert.ok(!results([list[1],timed("z",last,5,140)]).items.some(i=>i.title==="Longer duration"));
});

test("Paired comparisons require matching resistance and session",()=>{
  const card=(id,date,left_reps,right_reps,right_weight)=>session(id,date,[{left_weight:20,right_weight,left_reps,right_reps}],"separate");
  const list=[card("a",first,9,5,20),card("b",next,9,8,20),card("c",last,10,8,30)];
  const {sessions}=periodData(exerciseIndex(list)[0].entries,"separate","both");
  assert.deepEqual(paired(sessions,20).map(p=>p.value),[4,1]);
  assert.deepEqual(paired(sessions).map(p=>p.value),[0,0,-10]);
});

test("Inclusive 30-day window, leap calendar, distinct gap endpoints and separate rolling slots",()=>{
  assert.deepEqual(bounds({period:"recent"},"2024-03-01"),["2024-02-01","2024-03-01"]);
  const days=monthDays("2024-02",first,last);
  assert.equal(days.length,29);
  assert.equal(days[13].outside,true);
  assert.equal(days[14].outside,false);
  const {entries}=exerciseIndex([session("a",next,[set(0,2)]),session("b",last,[set(1,5)])])[0];
  assert.deepEqual(trends(periodData(entries,"standard","both").sessions,null,last).gaps,[{date:last,previous:next,gap:1}]);
  const series=rollingWeights([{date:"2024-03-04",morning:70},{date:"2024-03-05",morning:72,bedtime:80},
    {date:next,bedtime:82},{date:last,morning:74}]);
  assert.equal(series[2].bedtimeAverage,81);
  assert.equal(series[2].morningAverage,undefined);
  assert.equal(series[3].morningAverage,73);
});

test("Milestones are retained after the next workout, once per period",()=>{
  const workouts=Array.from({length:6},(_,i)=>session(String(i),"2024-03-0"+(i+1),[set(10,3)]));
  const result=results(workouts,first);
  assert.equal(result.milestone,5);
  assert.equal(result.items.filter(item=>item.title==="Exercise milestone").length,1);
  assert.equal(results(workouts,"2024-03-06").milestone,null);
});
