/** Read-only measurements shared by draft preview and exercise progress. */
import { displayMeasurement, formatDuration } from "../utils/exerciseWeights";
import { fields } from "../utils/trackingModes";
import "./RecordedSets.css";

// 01. Keep notes and gaps attached to their original saved rows.
export default function RecordedSets({ card }) {
  const sets = [...(card.workout_sets || [])].sort((a,b) => a.set_number - b.set_number);
  const mode = card.tracking_mode || "standard";
  return <div className="recorded-sets">
    {card.notes && <p>Exercise notes · {card.notes}</p>}
    {!sets.length && <small>No sets recorded</small>}
    {sets.map(row => {
      const set = { weight_unit:card.weight_unit, ...row, tracking_mode:mode };
      const incomplete = fields[mode].some(key => set[key] == null || set[key] === "" ||
        (!key.endsWith("weight") && Number(set[key]) <= 0));
      return <div key={row.id || row.set_number}>
        <strong>#{set.set_number}</strong> {displayMeasurement(set,"weight")} · {displayMeasurement(set,"reps")}
        {mode !== "timed" && " reps"}
        {mode !== "timed" && set.duration_seconds != null && " · " + formatDuration(set.duration_seconds)}
        {set.distance_km != null && " · " + set.distance_km + " km"}
        {incomplete && <small> · Incomplete</small>}
        {set.notes && <p>Set notes · {set.notes}</p>}
      </div>;
    })}
  </div>;
}
