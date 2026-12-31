/** Progress navigation and completed-workout highlights. No new network reads. */
import { useMemo, useState } from "react";
import { Activity, ChevronRight, Dumbbell, Scale, Trophy } from "lucide-react";
import { exerciseIndex, modes } from "../../utils/exerciseProgress";
import { bounds, displayDate, highlights, today } from "../../utils/progressInsights";
import { allTime, Range, Stats } from "./ProgressControls";
import ExerciseProgress from "./ExerciseProgress";
import BodyProgress from "./BodyProgress";
import "./ExerciseProgress.css";

const tabs=[["Highlights",Activity],["Exercises",Dumbbell],["Body Weight",Scale]];

// 01. Keep lifetime comparisons separate from the selected highlight window.
function Highlights({exercises,preferences,open}) {
  const [range,setRange]=useState({...allTime,period:"recent"});
  const [more,setMore]=useState(false);
  const [from,to]=bounds(range,today());
  const {items,sessions,dates,milestone}=useMemo(()=>highlights(exercises,preferences,from,to),[exercises,preferences,from,to]);
  const featured=items.filter((item,i)=>items.findIndex(other=>other.id===item.id)===i).slice(0,4);
  const visible=more ? items : featured;
  return <>
    <div className="pg-row"><h2>Training highlights</h2><Range range={range} setRange={value=>{setRange(value);setMore(false);}}/></div>
    {from && to && from>to ? <p>Choose a start date before the end date.</p> : <>
      <Stats items={[["Workouts",sessions],["Training days",dates],
        ["Days per week",dates && from && to ? (dates*7/Math.max(7,(Date.parse(to)-Date.parse(from))/86400000+1)).toFixed(1) : "—"]]}/>
      {milestone && <p className="pg-note">Workout milestone · {milestone} completed workouts reached</p>}
      <div className="pg-highlights">{visible.map(item=>
        <button key={[item.id,item.mode,item.title].join(":")} onClick={()=>open(item)}>
          <small>{item.priority===0 ? <Trophy size={14}/> : <Activity size={14}/>} {item.title}</small>
          <strong>{item.name} <ChevronRight size={16}/></strong>
          <span>{item.text}</span>
          <small>{displayDate(item.date)} · {modes[item.mode]}</small>
        </button>)}</div>
      {items.length>featured.length && <button className="text-btn" onClick={()=>setMore(!more)}>{more ? "Show fewer" : "See all comparisons"}</button>}
      {!items.length && <p className="muted">{sessions ? "No new comparisons yet. Explore individual sessions in Exercises." : "No recorded training in this period."}</p>}
    </>}
  </>;
}

// 02. The dashboard shortcut goes directly to check-in.
export default function ProgressPage({workouts,preferences,checkIn,...body}) {
  const [tab,setTab]=useState(checkIn ? "Body Weight" : "Highlights");
  const [target,setTarget]=useState(null);
  const exercises=useMemo(()=>exerciseIndex(workouts),[workouts]);
  return <section className="content pg">
    <div className="pg-switch pg-main" role="group" aria-label="Progress view">
      {tabs.map(([name,Icon])=><button key={name} aria-pressed={tab===name} onClick={()=>setTab(name)}><Icon size={16}/>{name}</button>)}
    </div>
    {tab==="Highlights" && <Highlights exercises={exercises} preferences={preferences}
      open={item=>{setTarget(item);setTab("Exercises");}}/>}
    {tab==="Exercises" && <ExerciseProgress exercises={exercises} preferences={preferences} target={target}/>}
    {tab==="Body Weight" && <BodyProgress {...body}/>}
  </section>;
}
