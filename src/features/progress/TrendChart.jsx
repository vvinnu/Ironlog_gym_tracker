/** Progress charts use UTC calendar days for the continuous horizontal axis. */
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { day } from "../../utils/exerciseProgress";
import { displayDate, isoDay, num } from "../../utils/progressInsights";

const colors=["#baff49","#6edbff"];
const right=key=>key.startsWith("right") || key.startsWith("bedtime");

function Reading({active,payload,format,bars}) {
  if (!active || !payload?.length) return null;
  const point=payload[0].payload;
  return <div className="pg-tip">
    {bars && displayDate(point.previous)+" → "}{displayDate(point.date)}
    {payload.map(p=><div key={p.dataKey} style={{color:p.color}}>{p.name} · {format(p.value,p.dataKey)}</div>)}
  </div>;
}

// 01. Show actual observations only. Diamonds mark new lifetime records.
export default function TrendChart({points,series,format=num,axis=num,bars=false,weight=false,markers={},title}) {
  const data=points.filter(p=>series.some(([key])=>p[key]!=null)).map(p=>({...p,x:day(p.date)}));
  if (!data.length) return <p>No readings for this selection.</p>;
  const Chart=bars ? BarChart : LineChart;
  const first=data[0].x, last=data.at(-1).x;
  const pad=bars ? Math.max(1,(last-first)/Math.max(2,data.length)) : first===last ? 1 : 0;
  const values=data.flatMap(p=>series.map(([key])=>p[key]).filter(Number.isFinite));
  const low=Math.min(...values),high=Math.max(...values);
  const margin=Math.max(1,high*.05,(high-low)*.1);
  return <section className="pg-chart">
    <h3>{title}</h3>
    {series.length>1 && <div className="pg-legend">{series.map(([key,name])=>
      <span key={key} style={{color:colors[+right(key)]}}>{key.endsWith("Average") ? "···" : right(key) ? "– –" : "━"} {name}</span>)}</div>}
    <ResponsiveContainer width="100%" height={202} minWidth={0}>
      <Chart data={data} margin={{top:12,right:20,bottom:0,left:0}}>
        <CartesianGrid stroke="#29303c" vertical={false}/>
        <XAxis dataKey="x" type="number" domain={[first-pad,last+pad]} allowDataOverflow
          ticks={data.map(d=>d.x)} minTickGap={12} interval="preserveStartEnd"
          tickFormatter={v=>displayDate(isoDay(v),last-first<300)} fontSize={10} stroke="#a1aabb" tickLine={false}/>
        <YAxis domain={weight ? [Math.max(0,low-margin),high+margin] : [0,"auto"]} tickCount={5}
          tickFormatter={axis} width={46} fontSize={10} stroke="#a1aabb" allowDecimals={weight} axisLine={false} tickLine={false}/>
        <Tooltip content={<Reading format={format} bars={bars}/>} cursor={{stroke:"#747f94",fill:"#ffffff0c"}}/>
        {bars ? <Bar dataKey="gap" name="Gap" fill={colors[0]} radius={[4,4,0,0]} maxBarSize={28} isAnimationActive={false}/> :
          series.map(([key,name])=>{
            const color=colors[+right(key)];
            const average=key.endsWith("Average");
            return <Line key={key} name={name} dataKey={key} stroke={color} strokeWidth={average ? 1.5 : 2.3}
              isAnimationActive={false} strokeDasharray={average ? "2 4" : right(key) ? "6 3" : undefined}
              dot={({cx,cy,payload})=>{
                if (cy==null || payload[key]==null) return <g key={payload.date}/>;
                const event=markers[key]?.[payload.date];
                return event==="Record" ? <path key={payload.date} fill="#ffce71" d={`M${cx} ${cy-5}l5 5-5 5-5-5z`}/> :
                  <circle key={payload.date} cx={cx} cy={cy} r={event ? 4 : average ? 1.5 : 2.6} fill={color}
                    stroke={event ? "#fff" : color}/>;
              }}/>;
          })}
      </Chart>
    </ResponsiveContainer>
    {Object.keys(markers).length>0 && <small>○ First / latest · ◆ New lifetime record</small>}
  </section>;
}
