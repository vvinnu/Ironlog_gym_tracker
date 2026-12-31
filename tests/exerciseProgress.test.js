/** Regression checks for the exercise progress panel. */
import test from "node:test";
import assert from "node:assert/strict";
import { change, exerciseIndex, periodData, periodStart, trends } from "../src/utils/exerciseProgress.js";

const today = "2026-03-12";
function session(date,sets,mode="standard",id="a") {
  return {status:"completed",workout_date:date,workout_exercises:[
    {exercise_id:id,exercise_name:"Curl",tracking_mode:mode,workout_sets:sets}
  ]};
}

test("Original dates, custom IDs, rolling month ends, distinct gaps and same-date maxima",()=>{
  assert.equal(periodStart("2024-03-31",1),"2024-02-29");
  assert.equal(periodStart("2024-02-29",12),"2023-02-28");
  const indexed = exerciseIndex([
    session("2026-03-10",[{weight:15,reps:4}]),session("2026-03-07",[{weight:0,reps:5}]),
    session("2026-03-10",[{weight:20,reps:3}]),session("2026-03-09",[{weight:10,reps:6}]),
    session("2026-01-01",[]), session(today,[{weight:0,reps:1}],"standard","b"),{...session(today,[]),status:"draft"}
  ]);
  assert.equal(indexed.length,2);
  const {sessions} = periodData(indexed[0].entries,"standard","both","2026-03-07","2026-03-10");
  assert.equal(sessions.length,4);
  const result = trends(sessions,0,today);
  assert.deepEqual(result.points.map(p=>p.singleWeight),[0,10,20]);
  assert.deepEqual([result.shortest,result.longest,result.average,result.since],[1,2,1.5,2]);
  assert.deepEqual(change(result.points,"singleWeight"),{first:0,last:20,delta:20,percent:null});
  assert.equal(change(result.points.slice(1),"singleWeight").percent,100);
});

test("Equivalent resistance across units, missing loads, no fabricated first gap",()=>{
  const [{entries}] = exerciseIndex([session(today,[
    {weight:10,reps:4},{weight:22.05,weight_unit:"lbs",reps:6},
    {weight:11,reps:10},{weight:null,reps:90}
  ])]);
  const {sessions,loads} = periodData(entries,"standard","both");
  assert.deepEqual(loads,[10,11]);
  const result = trends(sessions,10,today);
  assert.equal(result.points[0].single,6);
  assert.equal(result.average,null);
  assert.equal(change(result.points,"singleWeight").delta,null);
  assert.equal(trends([],null,today).since,null);
  assert.deepEqual(exerciseIndex([]),[]);
});

test("Shared weight has one line and paired reps, timed history stays separate",()=>{
  const [{entries}] = exerciseIndex([
    session(today,[{weight:10,left_reps:8,right_reps:6}],"shared"),
    session(today,[{weight:0,duration_seconds:90},{weight:5,duration_seconds:300}],"timed")
  ]);
  const shared = trends(periodData(entries,"shared","both").sessions,10,today);
  assert.deepEqual(shared.points,[{date:today,singleWeight:10,left:8,right:6}]);
  assert.equal(shared.differences.reps.value,2);
  const timed = trends(periodData(entries,"timed","both").sessions,0,today);
  assert.deepEqual(timed.points,[{date:today,singleWeight:5,single:90}]);
});

test("Separate weights never pair unrelated sessions or convert absent sides to zero",()=>{
  const [{entries}] = exerciseIndex([
    session(today,[{left_weight:10,right_weight:12,left_reps:4,right_reps:5}],"separate"),
    session(today,[{right_weight:10,right_reps:3}],"separate")
  ]);
  const view = side => trends(periodData(entries,"separate",side).sessions,10,today);
  const both = view("both");
  assert.equal(both.differences.Weight.value,-2);
  assert.equal(both.differences.reps,undefined);
  assert.equal(view("left").points[0].rightWeight,undefined);
  assert.equal(view("right").points[0].left,undefined);
  assert.equal(view("right").points[0].right,3);
});

test("Rounded conversion cannot merge two different loads from one unit",()=>{
  const [{entries}] = exerciseIndex([session(today,[
    {weight:10,reps:2},{weight:22.04,weight_unit:"lbs",reps:5},
    {weight:22.05,weight_unit:"lbs",reps:9}
  ])]);
  const {sessions,loads} = periodData(entries,"standard","both");
  assert.equal(loads.length,2);
  assert.notEqual(sessions[0].rows[1].load,sessions[0].rows[2].load);
});
