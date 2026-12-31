/** Existing bodyweight check-in with range-scoped, separate daily series. */
import { useState } from "react";
import { ChevronDown } from "lucide-react";
import BodyWeightCheckIn from "../../components/BodyWeightCheckIn";
import { rollingWeights, weightTrend } from "../../utils/weightTrends";
import { bounds, displayDate, num, today } from "../../utils/progressInsights";
import { allTime, Range, Stats, Switch } from "./ProgressControls";
import TrendChart from "./TrendChart";

// 01. Never mix morning and bedtime measurements in changes or averages.
export default function BodyProgress(props) {
  const {weights,weightUnit}=props;
  const [range,setRange]=useState(allTime);
  const [slot,setSlot]=useState("Both");
  const [rolling,setRolling]=useState(false);
  const [from,to]=bounds(range,today());
  const points=weightTrend(weights,weightUnit,slot.toLowerCase()).filter(p=>(!from || p.date>=from) && (!to || p.date<=to));
  const series=[["morning","Morning"],["bedtime","Bedtime"]].filter(([,name])=>slot==="Both" || name===slot);
  const format=value=>num(value)+" "+weightUnit;
  return <div className="pg-body">
    <div className="panel"><BodyWeightCheckIn {...props}/></div>
    <div className="panel">
      <div className="pg-row"><h2>Weight trend</h2><Range range={range} setRange={setRange}/></div>
      <Switch options={["Both","Morning","Bedtime"]} value={slot} onChange={setSlot} label="Check-in period"/>
      {!points.length ? <p>{from && to && from>to ? "Check the date range." : "No check-ins in this period."}</p> : <>
        <Stats items={series.flatMap(([key,name])=>{
          const values=points.map(p=>p[key]).filter(Number.isFinite);
          return [[name+" · latest",values.length ? format(values.at(-1)) : "—"],
            [name+" · change",values.length>1 ? format(values.at(-1)-values[0]) : "—"]];
        })}/>
        <label className="pg-check"><input type="checkbox" checked={rolling} onChange={e=>setRolling(e.target.checked)}/>7-day rolling average</label>
        <TrendChart title={"Check-ins · "+weightUnit} points={rolling ? rollingWeights(points) : points}
          weight format={format} series={rolling ? [...series,...series.map(([key,name])=>[key+"Average",name+" avg"])] : series}/>
        <details><summary><ChevronDown size={16}/> Measurement history</summary>
          {[...points].reverse().map(p=><div className="pg-row" key={p.date}>
            <strong>{displayDate(p.date)}</strong>
            <div>{series.map(([key,name])=>p[key]!=null && <small key={key}>{name} · {format(p[key])}</small>)}</div>
          </div>)}
        </details>
      </>}
    </div>
  </div>;
}
