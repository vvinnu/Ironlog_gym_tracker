/** Controlled set editor for WorkoutLogger. No network or storage access. */
import { useState } from "react";
import { changeTrackingUnit, fields, switchMode } from "../utils/trackingModes.js";
import "./TrackingRows.css";

const labels = {
  weight: "Weight", reps: "Reps", left_weight: "Left weight", right_weight: "Right weight",
  left_reps: "Left reps", right_reps: "Right reps",
};

// 01. Card-level controls and conflict resolution
/** The parent owns draft rows, gap confirmation, validation and saving. */
export default function TrackingRows({ card, onChange, onRemove, disabled = false }) {
  const [conflict, setConflict] = useState(null);
  const mode = card.tracking_mode || "standard";
  const update = rows => onChange({ ...card, rows, saved: false });

  function selectMode(target, choice) {
    try {
      const changed = switchMode(card, target, choice);
      setConflict(null);
      onChange(changed);
    } catch (error) {
      setConflict({ target, message: error.message });
    }
  }

  return (
    <div className="tracking-rows">
      <label>Tracking
        <select value={mode} disabled={disabled || !!conflict}
          onChange={event => selectMode(event.target.value)}>
          <option value="standard">Standard</option>
          <option value="shared">Unilateral · Shared weight</option>
          <option value="separate">Unilateral · Separate weights</option>
        </select>
      </label>
      {conflict && (
        <div role="alert">
          <p>{conflict.message} This applies to all sets. Review the values below before replacing them.</p>
          {["left", "right", ...(mode === "standard" ? ["both"] : [])].map(choice => (
            <button type="button" key={choice} disabled={disabled}
              onClick={() => selectMode(conflict.target, choice)}>Use {choice}</button>
          ))}
          <button type="button" onClick={() => setConflict(null)}>Cancel</button>
        </div>
      )}
      <div className="ironlog-unit-toggle">
        {["kg", "lbs"].map(unit => (
          <button type="button" key={unit} disabled={disabled || !!conflict}
            aria-pressed={unit === card.weight_unit}
            onClick={() => onChange(changeTrackingUnit(card, unit))}>{unit}</button>
        ))}
      </div>
      {card.rows.map((row, index) => (
        <fieldset key={row.id} disabled={disabled || !!conflict}>
          <legend>Set {index + 1}</legend>
          {row.duration_seconds != null && <span>{row.duration_seconds} seconds</span>}
          {row.distance_km != null && <span>{row.distance_km} km</span>}
          {fields[mode].map(key => {
            const load = key.endsWith("weight");
            const raw = row[key] ?? "";
            return (
              <label key={key} className={key === "weight" && mode === "shared" ? "shared-load" : ""}>
                {labels[key]}{load && " (" + card.weight_unit + ")"}
                <input type="number" min={load ? 0 : 1} step={load ? "any" : 1}
                  inputMode={load ? "decimal" : "numeric"}
                  value={load && raw !== "" ? Number(Number(raw).toFixed(2)) : raw}
                  onChange={event => update(card.rows.map(item => item === row
                    ? { ...item, [key]: event.target.value } : item))} />
              </label>
            );
          })}
          {onRemove && <button type="button" onClick={() => onRemove(row)}>Remove set</button>}
        </fieldset>
      ))}
      <button className="ironlog-add-set" type="button" disabled={disabled || !!conflict}
        onClick={() => update([...card.rows, { id: crypto.randomUUID() }])}>Add another set</button>
    </div>
  );
}
