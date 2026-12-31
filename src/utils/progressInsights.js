/** Calendar, record and comparable-session insights derived from saved history. */
import { day, equivalent, periodData, periodStart } from "./exerciseProgress.js";
import { formatDuration, KG_PER_LB } from "./exerciseWeights.js";

// 01. All date arithmetic uses calendar days, independent of local DST.
export const isoDay = n => new Date(n*86400000).toISOString().slice(0,10);
export const today = () => new Date().toLocaleDateString("sv-SE");
export const displayDate = (date,short=false) => new Date(date+"T12:00:00Z").toLocaleDateString("en-GB",
  {day:"numeric",month:"short",year:short ? undefined : "numeric",timeZone:"UTC"});
export const num = n => Number.isFinite(n) ? String(+n.toFixed(2)) : "—";
export const weightText = (kg,unit) => kg == null ? "—" : num(unit==="lbs" ? kg/KG_PER_LB : kg)+" "+unit;
export const metricText = (n,timed) => n == null ? "—" : timed ? formatDuration(n) : n+" reps";

export function bounds(range,end) {
  if (range.period==="custom") return [range.from,range.to];
  if (range.period==="all") return ["",""];
  return [range.period==="recent" ? isoDay(day(end)-29) : periodStart(end,+range.period),end];
}

export function monthDays(month,from,to) {
  const first = day(month+"-01");
  const date = new Date(first*86400000);
  const start = (date.getUTCDay()+6)%7;
  date.setUTCMonth(date.getUTCMonth()+1,0);
  return Array.from({length:date.getUTCDate()},(_,i) => {
    const date = isoDay(first+i);
    return {date,column:i===0 ? start+1 : undefined,outside:!!((from && date<from)||(to && date>to))};
  });
}

// 02. A best set keeps its own weight, reps or time and session identity.
export function bestSet(rows,side,load) {
  return rows.filter(r => (!side || r.key===side) && (load==null || r.load===load))
    .reduce((best,row) => {
      if (!best) return row;
      const same = row.load!=null && best.load!=null ? row.load===best.load : equivalent(row,best);
      return (load!=null || same ? row.value>best.value : row.kg>best.kg) ? row : best;
    },null);
}

/** Compare to earlier sessions, never a duplicate set within the same session. */
export function records(sessions,side) {
  let record;
  return sessions.flatMap(session => {
    const row = bestSet(session.rows,side);
    if (!row) return [];
    const equal = record && equivalent(row,record);
    const status = !record ? "First" : equal ? "Matched" : row.kg>record.kg ? "Record" : "";
    if (!record || status==="Record") record=row;
    return [{...session,row,status,record}];
  });
}

export function comparable(sessions,side,load) {
  return sessions.flatMap(session => {
    const row=bestSet(session.rows,side,load);
    return row ? [{...row,date:session.date}] : [];
  });
}

export function paired(sessions,load) {
  return sessions.flatMap(({rows,date}) => {
    const left=bestSet(rows,"left",load), right=bestSet(rows,"right",load);
    if (!left || !right) return [];
    const value=load==null ? (equivalent(left,right) ? 0 : left.kg-right.kg) : left.value-right.value;
    return [{date,value,left,right}];
  });
}

export function comparison(first,last,format) {
  if (first==null || last==null) return "Another comparable session is needed.";
  return first===last ? "Unchanged at "+format(last)+"." :
    (last>first ? "Increased" : "Decreased")+" from "+format(first)+" to "+format(last)+".";
}

// 03. Surface one recent comparison per category and exercise, ranked by relevance.
function milestoneInPeriod(count,periodCount) {
  const milestone=count>=10 ? Math.floor(count/10)*10 : 5;
  return milestone<=count && milestone>count-periodCount ? milestone : null;
}

export function highlights(exercises,preferences,from,to) {
  const items=[];
  const workouts=new Map();
  const inRange=date=>(!from || date>=from) && (!to || date<=to);
  for (const exercise of exercises) {
    const {id,name,entries}=exercise;
    for (const {workout,date} of entries) workouts.set(workout.id,date);
    const unit=preferences?.[id]?.weight_unit || entries[0].card.weight_unit || "lbs";
    const weight=kg=>weightText(kg,unit);
    for (const mode of new Set(entries.map(e=>e.mode))) {
      const {sessions}=periodData(entries,mode,"both");
      const recent=sessions.filter(s=>inRange(s.date));
      if (!recent.length) continue;
      const latest=recent.at(-1);
      const timed=mode==="timed", bilateral=["shared","separate"].includes(mode);
      const add=(priority,title,text,date,view="Strength",side="",load)=>items.push({
        id,name,mode,title,text,date,priority,view,side,load
      });
      for (const side of mode==="separate" ? ["left","right"] : [null]) {
        const history=records(sessions,side);
        const visible=history.filter(s=>inRange(s.date));
        const last=visible.at(-1);
        if (!last) continue;
        const label=side ? side+" · " : "";
        const pair=(a,b)=>label+weight(a.row.kg)+" → "+weight(b.row.kg)+" · "+displayDate(a.date);
        const pr=visible.findLast(s=>s.status==="Record");
        if (pr) {
          const old=history[history.indexOf(pr)-1].record;
          add(0,"New lifetime record",label+weight(old.kg)+" → "+weight(pr.row.kg),pr.date,"Strength",side);
        } else if (last.status==="Matched" && last.row.kg>0) {
          add(4,"Lifetime record matched",label+weight(last.row.kg)+" again",last.date,"Strength",side);
        } else {
          const prior=history[history.indexOf(last)-1];
          const improved=a=>a && last.row.kg>a.row.kg && !equivalent(last.row,a.row);
          if (improved(prior)) add(1,"Up since previous session",pair(prior,last),last.date,"Strength",side);
          else if (improved(visible[0])) add(2,"Up over this period",pair(visible[0],last),last.date,"Strength",side);
        }
      }
      const loads=[...new Set(latest.rows.map(r=>r.load))].sort((a,b)=>b-a);
      for (const side of bilateral ? ["left","right"] : ["single"]) {
        for (const load of loads) {
          const current=bestSet(latest.rows,side,load);
          if (!current) continue;
          const previous=comparable(sessions.slice(0,sessions.indexOf(latest)),side,load).at(-1);
          if (!previous || current.value<=previous.value) continue;
          const metric=v=>metricText(v,timed);
          add(1,timed ? "Longer duration" : "More reps",
            (bilateral ? side+" · " : "")+metric(previous.value)+" → "+metric(current.value)+" at "+weight(current.kg)+" · "+displayDate(previous.date),
            latest.date,timed ? "Duration" : "Reps",side,load);
          break;
        }
      }
      if (bilateral) {
        for (const load of loads) {
          const pairs=paired(recent,load);
          const last=pairs.at(-1), prior=pairs.at(-2);
          if (!last || last.date!==latest.date || (!last.value && !prior?.value)) continue;
          add(3,"Side comparison","L "+last.left.value+" · R "+last.right.value+" reps at "+weight(load)+
            (prior ? " · gap "+Math.abs(prior.value)+" → "+Math.abs(last.value) : ""),last.date,"Reps","both",load);
          break;
        }
        if (mode==="separate") {
          const last=paired(recent).at(-1);
          if (last?.value) add(3,"Side loads","L "+weight(last.left.kg)+" · R "+weight(last.right.kg),last.date);
        }
      }
      const count=sessions.indexOf(latest)+1;
      const milestone=milestoneInPeriod(count,recent.length);
      if (milestone) add(2,"Exercise milestone",milestone+" completed sessions",sessions[milestone-1].date,"Consistency");
    }
  }
  const dates=[...workouts.values()].sort();
  const visible=dates.filter(inRange);
  const count=dates.filter(d=>!to || d<=to).length;
  const seen=new Set();
  const ranked=items.sort((a,b)=>a.priority-b.priority || b.date.localeCompare(a.date) || a.id.localeCompare(b.id))
    .filter(item=>{
      const key=item.id+":"+item.mode+":"+item.title;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  return {items:ranked,sessions:visible.length,dates:new Set(visible).size,
    milestone:milestoneInPeriod(count,visible.length)};
}
