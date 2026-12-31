/** Shared local date controls and compact summaries. */
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { day } from "../../utils/exerciseProgress";
import { displayDate, isoDay, monthDays } from "../../utils/progressInsights";

export const allTime={period:"all",from:"",to:""};
const periods=[["all","All time"],["recent","Last 30 days"],["1","1 month"],["3","3 months"],["6","6 months"],["12","1 year"],["custom","Custom"]];

// 01. Controlled inputs retain filters when detail panels change.
export function Range({range,setRange}) {
  const bind=key=>({value:range[key],onChange:e=>setRange({...range,[key]:e.target.value})});
  return <div className="pg-range">
    <select aria-label="Period" {...bind("period")}>{periods.map(([id,label])=>
      <option value={id} key={id}>{label}</option>)}</select>
    {range.period==="custom" && <div>
      <label>From<input type="date" {...bind("from")}/></label>
      <label>To<input type="date" {...bind("to")}/></label>
    </div>}
  </div>;
}

export function Switch({options,value,onChange,label}) {
  return <div className="pg-switch" role="group" aria-label={label}>{options.map(option=>
    <button type="button" key={option} aria-pressed={option===value} onClick={()=>onChange(option)}>{option}</button>
  )}</div>;
}

export function Stats({items}) {
  return <div className="pg-stats">{items.map(([label,value])=>
    <div key={label}><small>{label}</small><strong>{value}</strong></div>)}</div>;
}

// 02. The date opens every valid session on that day in the current exercise.
export function Calendar({points,from,to,onOpen}) {
  const [month,setMonth]=useState(points.at(-1).date.slice(0,7));
  const dates=new Set(points.map(p=>p.date));
  const days=monthDays(month,from,to);
  const shift=offset=>setMonth(isoDay(day(offset<0 ? days[0].date : days.at(-1).date)+offset).slice(0,7));
  return <div className="pg-calendar">
    <div className="pg-row">
      <button aria-label="Previous month" disabled={month<=points[0].date.slice(0,7)} onClick={()=>shift(-1)}><ChevronLeft size={17}/></button>
      <strong>{displayDate(month+"-01").slice(2)}</strong>
      <button aria-label="Next month" disabled={month>=points.at(-1).date.slice(0,7)} onClick={()=>shift(1)}><ChevronRight size={17}/></button>
    </div>
    <div className="pg-days">
      {["M","T","W","T","F","S","S"].map((letter,i)=><small key={i}>{letter}</small>)}
      {days.map(({date,column,outside})=><button key={date} style={{gridColumn:column}}
        className={outside ? "outside" : ""} disabled={!dates.has(date)} aria-label={displayDate(date)}
        onClick={()=>onOpen(date)}>{+date.slice(-2)}</button>)}
    </div>
  </div>;
}
