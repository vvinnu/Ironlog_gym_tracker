/** Exercise selection, period filters and one focused detail panel at a time. */
import { useMemo, useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import { KG_PER_LB } from "../../utils/exerciseWeights";
import { modes, periodData, trends, equivalent } from "../../utils/exerciseProgress";
import { bestSet, bounds, comparable, comparison, displayDate, metricText, num, paired, records, today, weightText } from "../../utils/progressInsights";
import RecordedSets from "../../components/RecordedSets";
import { allTime, Calendar, Range, Stats, Switch } from "./ProgressControls";
import TrendChart from "./TrendChart";

const names={left:"Left",right:"Right",single:"Best",both:"Both sides"};
const title=mode=>mode==="timed" ? "Duration" : "Reps";

// 01. Keep the identity separate from the search text, including duplicate names.
function Picker({exercises,chosen,select}) {
  const [query,setQuery]=useState(null);
  const [cursor,setCursor]=useState(0);
  const options=exercises.filter(e=>e.name.toLowerCase().includes((query||"").trim().toLowerCase()));
  function choose(item) {
    if (item) select(item.id);
    setQuery(null);
  }
  return <div className="pg-picker" onClick={e=>{if(e.target===e.currentTarget)e.currentTarget.querySelector("input").focus();}}>
    <Search size={16}/>
    <input role="combobox" aria-label="Exercise" aria-controls="exercise-options" aria-expanded={query!==null}
      aria-activedescendant={query!==null && options[cursor] ? "option-"+cursor : undefined}
      placeholder="Find an exercise" autoComplete="off" value={query ?? chosen?.name ?? ""}
      onFocus={()=>{setQuery("");setCursor(0);}} onClick={()=>{if(query===null)setQuery("");}}
      onBlur={()=>setQuery(null)} onChange={e=>{setQuery(e.target.value);setCursor(0);}}
      onKeyDown={e=>{
        if (e.key==="Escape") e.target.blur();
        if (e.key==="Enter") {choose(options[cursor]);e.target.blur();}
        if (["ArrowDown","ArrowUp"].includes(e.key)) {
          e.preventDefault();
          const next=Math.max(0,Math.min(options.length-1,cursor+(e.key==="ArrowDown" ? 1 : -1)));
          setCursor(next);
          document.getElementById("option-"+next)?.scrollIntoView({block:"nearest"});
        }
      }}/>
    <ChevronDown size={16}/>
    {query!==null && <div id="exercise-options" role="listbox">
      {!options.length && <p>No matching exercises</p>}
      {options.map((item,i)=><button tabIndex={-1} key={item.id} role="option" id={"option-"+i}
        aria-selected={cursor===i} onPointerDown={e=>e.preventDefault()} onClick={()=>choose(item)}>
        {item.name}{options.some(other=>other.id!==item.id && other.name===item.name) && " · "+item.id.slice(0,6)}
      </button>)}
    </div>}
  </div>;
}

// 02. Session summaries keep a weight and its own metric together.
function History({sessions,sides,weight,timed,selected,clear}) {
  return <div>
    {selected && <button className="text-btn" onClick={clear}>All sessions in range</button>}
    {[...sessions].reverse().filter(s=>!selected || s.date===selected).map(({card,workout,rows,date})=>
      <details key={workout.id} open={selected===date || undefined}>
        <summary><ChevronDown size={17}/><strong>{displayDate(date)} · {workout.name}</strong>
          <small>{card.workout_sets.length} {card.workout_sets.length===1 ? "set" : "sets"}</small>
          {sides.map(key=>{
            const top=bestSet(rows,key);
            return top && <small key={key}>{names[key]} · {weight(top.kg)} · {metricText(top.value,timed)}</small>;
          })}
        </summary>
        {workout.notes && <p>Workout · {workout.notes}</p>}
        <RecordedSets card={card}/>
      </details>)}
  </div>;
}

// 03. Strength uses daily chart maxima and separately labelled session records.
function Strength({all,sessions,points,sides,mode,weight,unit}) {
  const markers={};
  const keys=mode==="shared" ? ["single"] : sides;
  const summaries=keys.map(key=>{
    const side=key==="single" ? null : key;
    const history=records(all,side);
    const period=records(sessions,side);
    const first=period[0]?.row, last=period.at(-1)?.row;
    const delta=period.length>1 ? (equivalent(first,last) ? 0 : last.kg-first.kg) : null;
    const events={};
    if (first) {
      events[period[0].date]="First";
      events[period.at(-1).date]="Latest";
      for (const h of history) if (h.status==="Record") events[h.date]="Record";
    }
    markers[key+"Weight"]=events;
    return {key,first,last,delta,best:history.at(-1)?.record};
  });
  const diff=mode==="separate" && sides.length===2 && paired(sessions).at(-1);
  return <>
    <div className="pg-pairs">{summaries.map(({key,first,last,delta,best})=>
      <div key={key} className={key}>
        <strong>{mode==="shared" ? "Shared" : names[key]} weight</strong>
        <div>Start · {weight(first?.kg)}</div><div>Latest · {weight(last?.kg)}</div>
        <div>Change · {weight(delta)}{delta!=null && first.kg>0 && " ("+num(delta/first.kg*100)+"%)"}</div>
        <div>Lifetime best · {weight(best?.kg)}</div>
      </div>)}</div>
    <TrendChart title={"Daily best · "+unit} points={points} markers={markers} weight
      series={keys.map(k=>[k+"Weight",mode==="shared" ? "Shared" : names[k]])}
      format={weight} axis={kg=>num(unit==="lbs" ? kg/KG_PER_LB : kg)}/>
    <p className="pg-note">{summaries.map(({key,first,last,delta})=>
      <span key={key}>{keys.length>1 && names[key]+" · "}{comparison(delta==null ? null : first.kg,delta===0 ? first.kg : last?.kg,weight)}</span>)}
      {diff && <span>{displayDate(diff.date)} · Left − right {weight(diff.value)}</span>}
    </p>
  </>;
}

function Comparable({sessions,points,sides,timed,loads,load,setLoad,weight}) {
  const format=n=>metricText(n,timed);
  const pairs=sides.length===2 ? paired(sessions,load) : [];
  const prev=pairs.at(-2), last=pairs.at(-1);
  return <>
    <label>Compare at<select value={load} onChange={e=>setLoad(+e.target.value)}>
      {loads.map(kg=><option key={kg} value={kg}>{weight(kg)}</option>)}
    </select></label>
    <div className="pg-pairs">{sides.map(side=>{
      const rows=comparable(sessions,side,load);
      const a=rows.at(-2), b=rows.at(-1);
      return <div key={side} className={side}><strong>{names[side]}</strong>
        <div>Previous · {format(a?.value)}</div><div>Latest · {format(b?.value)}</div>
        <small>{b ? displayDate(b.date) : "No matching sets"}</small>
        {a && <div>{b.value>a.value ? "Improved by "+format(b.value-a.value) : comparison(a.value,b.value,format)}</div>}
      </div>;
    })}</div>
    <TrendChart title={(timed ? "Duration (mm:ss)" : "Reps")+" at "+weight(load)}
      series={sides.map(k=>[k,names[k]])} points={points} axis={timed ? format : num}
      format={v=>format(v)+" at "+weight(load)}/>
    {last && <p className="pg-note">Recorded side difference at {weight(load)} · {prev ? comparison(Math.abs(prev.value),Math.abs(last.value),format) : format(Math.abs(last.value))}</p>}
  </>;
}

// 04. Keep side, mode and date filtering outside the individual views.
function Series({exercise,preference,target}) {
  const available=[...new Set(exercise.entries.map(e=>e.mode))];
  const [mode,setMode]=useState(target?.mode || available[0]);
  const [side,setSide]=useState("both");
  const [unit,setUnit]=useState(preference?.weight_unit || exercise.entries[0].card.weight_unit || "lbs");
  const [range,setRange]=useState(allTime);
  const [view,setView]=useState(target?.view || "Strength");
  const [selected,setSelected]=useState(target?.load);
  const [date,setDate]=useState(null);
  const now=today();
  const [from,to]=bounds(range,now);
  const sides=["shared","separate"].includes(mode) ? side==="both" ? ["left","right"] : [side] : ["single"];
  const {sessions,loads}=useMemo(()=>periodData(exercise.entries,mode,side,from,to),[exercise,mode,side,from,to]);
  const all=useMemo(()=>periodData(exercise.entries,mode,side).sessions,[exercise,mode,side]);
  const load=loads.includes(selected) ? selected : loads.at(-1);
  const {points,gaps,average,longest,shortest,since}=trends(sessions,load,now);
  const weight=kg=>weightText(kg,unit);
  const latest=sessions.at(-1);
  const props={sessions,sides,points,weight,timed:mode==="timed"};
  return <>
    <div className="pg-row">
      <Range range={range} setRange={value=>{setRange(value);setDate(null);}}/>
      <div className="bw-unit-toggle">{["kg","lbs"].map(u=>
        <button key={u} aria-pressed={unit===u} className={unit===u ? "active" : ""} onClick={()=>setUnit(u)}>{u}</button>)}</div>
    </div>
    {available.length>1 ? <select value={mode} aria-label="Tracking mode" onChange={e=>{
      setMode(e.target.value);setSide("both");setView("Strength");setDate(null);setSelected(null);
    }}>{available.map(m=><option key={m} value={m}>{modes[m]}</option>)}</select> : <small>{modes[mode]}</small>}
    {sides[0]!=="single" && <Switch options={["Both sides","Left","Right"]} value={names[side]}
      onChange={value=>{setSide(value.split(" ")[0].toLowerCase());setDate(null);}} label="Side"/>}
    {!latest ? <p>{from && to && from>to ? "Check the date range." : "No matching sessions."}</p> : <>
      <small>{range.period==="all" ? "All time" : "Selected period"} · Last trained {displayDate(latest.date)}</small>
      <Stats items={[["Sessions",sessions.length],["Avg gap",average==null ? "—" : num(average)+" days"],
        ...(mode==="separate" ? sides : [null]).map(key=>[key ? names[key]+" latest best" : "Latest session best",weight(bestSet(latest.rows,key)?.kg)])]}/>
      <Switch label="Exercise view" options={["Strength",title(mode),"Consistency","History"]} value={view}
        onChange={value=>{setView(value);setDate(null);}}/>
      {view==="Strength" && <Strength {...props} mode={mode} all={all} unit={unit}/>}
      {view===title(mode) && <Comparable {...props} loads={loads} load={load} setLoad={setSelected}/>}
      {view==="Consistency" && <>
        <Stats items={[["Training dates",points.length],["Shortest gap",shortest==null ? "—" : shortest+" d"],
          ["Longest gap",longest==null ? "—" : longest+" d"],["Days since last",since]]}/>
        {gaps.length ? <TrendChart title="Days between sessions" points={gaps} bars series={[["gap","Days"]]} format={n=>n+" days"}/> :
          <p>Two training dates needed for gaps.</p>}
        <Calendar key={from+to+side} points={points} from={from} to={to} onOpen={d=>{setDate(d);setView("History");}}/>
      </>}
      {view==="History" && <History {...props} selected={date} clear={()=>setDate(null)}/>}
    </>}
  </>;
}

export default function ExerciseProgress({exercises,preferences,target}) {
  const [id,setId]=useState(target?.id);
  const exercise=exercises.find(e=>e.id===id);
  return <div className="panel pg-exercise">
    {!exercises.length ? <p>Complete a workout with recorded sets to see progress.</p> :
      <Picker exercises={exercises} chosen={exercise} select={setId}/>}
    {exercise && <Series key={id} exercise={exercise} preference={preferences?.[id]} target={target?.id===id ? target : null}/>}
  </div>;
}
