/** Exercise progress within ProgressPage. All filtering stays in memory. */
import { useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { change, exerciseIndex, modes, periodData, periodStart, trends } from "../../utils/exerciseProgress";
import { formatDuration, KG_PER_LB } from "../../utils/exerciseWeights";
import RecordedSets from "../../components/RecordedSets";
import "./ExerciseProgress.css";

const dash = "—";
const number = n => n == null ? dash : String(+n.toFixed(2));
const labels = {left:"Left",right:"Right",single:"Best",gap:"Days"};
const ranges = {1:"1 month",3:"3 months",6:"6 months",12:"1 year",all:"All time",custom:"Custom"};

// 01. Use only observed dates and label each series independently of colour.
function Graph({ title, points, lines, format = number, axis = number }) {
  const weights = lines[0].endsWith("Weight");
  const data = points.filter(p => lines.some(key => p[key] != null));
  return <section className="trend">
    <h3>{title}</h3>
    {lines.length > 1 && <small>● Left · <span>◆ Right (dashed)</span></small>}
    {!data.length ? <p className="muted">No comparable readings yet.</p> :
      <ResponsiveContainer width="100%" height={185} minWidth={0}>
        <LineChart data={data} margin={{top:12,right:14,bottom:2,left:0}}>
          <CartesianGrid stroke="#303746" vertical={false}/>
          <XAxis dataKey="date" tickFormatter={date => date.slice(2)} minTickGap={12} fontSize={10} stroke="#abb5c4"/>
          <YAxis tickFormatter={axis} width={54} fontSize={10} stroke="#abb5c4" allowDecimals={weights}
            domain={weights ? [min => Math.max(0,min-0.5), max => max+0.5] : [0,"auto"]}/>
          <Tooltip contentStyle={{background:"#151a23",borderColor:"#374151"}} formatter={format}/>
          {lines.map(key => {
            const side = key.replace("Weight","");
            const right = side === "right";
            return <Line key={key} dataKey={key} name={labels[side]} isAnimationActive={false}
              stroke={right ? "#6edbff" : "#baff49"} strokeWidth={2} strokeDasharray={right ? "5 4" : undefined}
              dot={right ? <Diamond/> : {r:3}}/>;
          })}
        </LineChart>
      </ResponsiveContainer>}
  </section>;
}

function Diamond({cx,cy,stroke}) {
  return cy == null ? null : <path fill={stroke} d={`M${cx} ${cy-4}l4 4-4 4-4-4z`}/>;
}

function Summary({points,lines,format,weight}) {
  return <div className="trend-summary">{lines.map(key => {
    const {first,last,delta,percent} = change(points,key);
    return <div key={key} className={key.startsWith("right") ? "right-side" : ""}>
      <strong>{labels[key.replace("Weight","")]} {weight ? "weight" : ""}</strong>
      <div>Start {first == null ? dash : format(first)}</div>
      <div>Latest {last == null ? dash : format(last)}</div>
      {weight && <div>Change {delta == null ? dash : format(delta)}
        {percent != null && " (" + number(percent) + "%)"}</div>}
    </div>;
  })}</div>;
}

// 02. Exercise-specific controls. Switching side keeps dates and display units.
function Series({exercise,preference}) {
  const available = [...new Set(exercise.entries.map(e => e.mode))];
  const [mode,setMode] = useState(available[0]);
  const [side,setSide] = useState("both");
  const [unit,setUnit] = useState(preference?.weight_unit || exercise.entries[0].card.weight_unit || "lbs");
  const [range,setRange] = useState("all");
  const [from,setFrom] = useState("");
  const [to,setTo] = useState("");
  const [selected,setSelected] = useState(null);
  const today = new Date().toLocaleDateString("sv-SE");
  const start = range === "custom" ? from : range === "all" ? "" : periodStart(today,+range);
  const end = range === "custom" ? to : range === "all" ? "" : today;
  const unilateral = mode === "shared" || mode === "separate";
  const timed = mode === "timed";
  const sides = unilateral ? (side === "both" ? ["left","right"] : [side]) : ["single"];
  const weights = (mode === "shared" ? ["single"] : sides).map(key => key+"Weight");
  const {sessions,loads} = useMemo(() => periodData(exercise.entries,mode,side,start,end),
    [exercise,mode,side,start,end]);
  const load = loads.includes(selected) ? selected : loads.at(-1);
  const {points,gaps,differences,average,longest,shortest,since} = trends(sessions,load,today);
  const convert = kg => number(unit === "kg" ? kg : kg/KG_PER_LB);
  const weight = kg => convert(kg) + " " + unit;
  const metric = timed ? formatDuration : number;
  const metricName = timed ? "Duration" : "Reps";
  const difference = (diff,format) => diff && <small>Left − right · {diff.date} · {format(diff.value)}</small>;

  return <>
    <div className="trend-controls">
      {available.length > 1 && <label>Tracking mode<select value={mode} onChange={e => {
        setMode(e.target.value); setSide("both"); setSelected(null);
      }}>{available.map(m => <option key={m} value={m}>{modes[m]}</option>)}</select></label>}
      <label>Period<select value={range} onChange={e => setRange(e.target.value)}>
        {["all","1","3","6","12","custom"].map(r => <option key={r} value={r}>{ranges[r]}</option>)}
      </select></label>
      <label>Unit<select value={unit} onChange={e => setUnit(e.target.value)}>
        <option>kg</option><option>lbs</option>
      </select></label>
      {range === "custom" && <>
        <label>From<input type="date" value={from} onChange={e => setFrom(e.target.value)}/></label>
        <label>To<input type="date" value={to} onChange={e => setTo(e.target.value)}/></label>
      </>}
    </div>
    {unilateral && <div className="trend-sides">{["both","left","right"].map(key =>
      <button type="button" key={key} aria-pressed={side === key} onClick={() => setSide(key)}>
        {key === "both" ? "Both sides" : labels[key]}</button>)}</div>}
    {start && end && start > end ? <p role="alert">From must be on or before To.</p> :
      !sessions.length ? <p>No sessions in this period.</p> : <>
        <small>{modes[mode]} · {range === "all" ? "Lifetime" : "Selected period"} · {sessions.length} {sessions.length === 1 ? "session" : "sessions"}</small>
        <Summary points={points} lines={weights} format={weight} weight/>
        {mode === "separate" && difference(differences.Weight,weight)}
        <Graph title={"Best weight ("+unit+")"} points={points} lines={weights} format={weight} axis={convert}/>
        {loads.length > 0 ? <>
          <label>Compare {metricName.toLowerCase()} at<select value={load} onChange={e => setSelected(+e.target.value)}>
            {loads.map(kg => <option key={kg} value={kg}>{weight(kg)}</option>)}
          </select></label>
          <Summary points={points} lines={sides} format={metric}/>
          {difference(differences.reps,number)}
          <Graph title={metricName+" at "+weight(load)} points={points} lines={sides}
            axis={metric} format={v => metric(v)+" at "+weight(load)}/>
        </> : <p>No comparable {metricName.toLowerCase()} at recorded weights.</p>}
        <h3>Training gaps</h3>
        <div>Days since last session in range · {number(since)}</div>
        {gaps.length ? <>
          <div>Average {number(average)} · Shortest {shortest} · Longest {longest}</div>
          <Graph title="Days between training dates" points={gaps} lines={["gap"]}/>
        </> : <p className="muted">Two training dates needed for gaps.</p>}
        <h3>Exercise history</h3>
        {[...sessions].reverse().map(({workout,card,date,rows}) =>
          <details key={workout.id}>
            <summary><ChevronDown size={16}/>{date} · {workout.name} · {card.workout_sets.length} {card.workout_sets.length === 1 ? "set" : "sets"}
              {sides.map(key => {
                const readings = rows.filter(r => r.key === key && r.kg != null)
                  .sort((a,b) => b.kg-a.kg || b.value-a.value);
                const top = readings[0];
                return <small key={key}>{labels[key]} · {top ? weight(top.kg) : dash} · {top?.value == null ? dash : metric(top.value)} {timed ? "mm:ss" : "reps"}</small>;
              })}
            </summary>
            {workout.notes && <p>Workout notes · {workout.notes}</p>}
            <RecordedSets card={card}/>
          </details>)}
      </>}
  </>;
}

// 03. Search within the authenticated user's completed history.
export default function ExerciseProgress({workouts,preferences}) {
  const exercises = useMemo(() => exerciseIndex(workouts),[workouts]);
  const [query,setQuery] = useState("");
  const [id,setId] = useState("");
  const options = exercises.filter(e => e.name.toLowerCase().includes(query.trim().toLowerCase()));
  const exercise = options.find(e => e.id === id);
  return <section className="panel exercise-progress">
    <h2>Exercise progress</h2>
    {!exercises.length ? <p>Complete a workout to see exercise progress.</p> : <>
      <div className="trend-controls">
        <label>Search<input type="search" value={query} placeholder="Find an exercise" onChange={e => setQuery(e.target.value)}/></label>
        <label>Exercise<select value={exercise?.id || ""} onChange={e => setId(e.target.value)}>
          <option value="">{options.length ? "Choose exercise" : "No matches"}</option>
          {options.map(e => <option key={e.id} value={e.id}>{e.name}
            {options.some(other => other.id !== e.id && other.name === e.name) && " · "+e.id.slice(0,6)}</option>)}
        </select></label>
      </div>
      {exercise && <Series key={exercise.id} exercise={exercise} preference={preferences?.[exercise.id]}/>}
    </>}
  </section>;
}
