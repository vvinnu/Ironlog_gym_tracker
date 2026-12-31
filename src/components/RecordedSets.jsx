/** Saved rows for cloud previews and exercise history. */
import { Fragment } from "react";
import { formatDuration } from "../utils/exerciseWeights";
import { fields } from "../utils/trackingModes";
import "./RecordedSets.css";

const labels={weight:"Weight",reps:"Reps",left_weight:"L wt",right_weight:"R wt",left_reps:"L reps",right_reps:"R reps",duration_seconds:"Time"};

// 01. Preserve the saved set sequence. Notes use their own full-width line.
export default function RecordedSets({card}) {
  const sets=[...(card.workout_sets || [])].sort((a,b)=>a.set_number-b.set_number);
  const keys=fields[card.tracking_mode || "standard"];
  return <div className="recorded-sets">
    {card.notes && <p>Exercise · {card.notes}</p>}
    {sets.length ? <table>
      <thead><tr><th>Set</th>{keys.map(key=><th key={key}>{labels[key]}
        {key.endsWith("weight") && <small>{card.weight_unit || sets[0].weight_unit || "kg"}</small>}</th>)}</tr></thead>
      <tbody>{sets.map(set=>{
        const incomplete=keys.some(key=>set[key]==null || set[key]==="" || (!key.endsWith("weight") && +set[key]<=0));
        const notes=[incomplete && "Incomplete",set.notes,
          card.tracking_mode!=="timed" && set.duration_seconds!=null && formatDuration(set.duration_seconds),
          set.distance_km!=null && set.distance_km+" km"].filter(Boolean);
        return <Fragment key={set.id || set.set_number}>
          <tr><th scope="row">{set.set_number}</th>{keys.map(key=>{
            const value=set[key];
            return <td key={key}>{value==null || value==="" ? "—" :
              key==="duration_seconds" ? formatDuration(value) : Number(Number(value).toFixed(2))}</td>;
          })}</tr>
          {notes.length>0 && <tr><td colSpan={keys.length+1}>{notes.join(" · ")}</td></tr>}
        </Fragment>;
      })}</tbody>
    </table> : <small>No sets recorded</small>}
  </div>;
}
