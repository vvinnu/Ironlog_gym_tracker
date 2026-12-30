/** Controlled set editor for WorkoutLogger. No network or storage access. */
import { useState } from "react";
import { X } from "lucide-react";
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
  const locked = disabled || !!conflict;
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
        <select value={mode} disabled={locked}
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
      <div className="ironlog-unit-toggle" role="group" aria-label={`Weight unit for ${card.name}`}>
        {["kg", "lbs"].map(unit => (
          <button type="button" key={unit} disabled={locked}
            aria-pressed={unit === card.weight_unit}
            onClick={() => onChange(changeTrackingUnit(card, unit))}>{unit}</button>
        ))}
      </div>
      <table className="tracking-sets" aria-label={`${card.name} sets in ${card.weight_unit}`}>
        <thead>
          <tr>
            <th scope="col">Set</th>
            {fields[mode].map(key => (
              <th scope="col" key={key}>
                {labels[key].replace("Left ", "L ").replace("Right ", "R ")}
              </th>
            ))}
            {onRemove && <th scope="col" aria-label="Remove set" />}
          </tr>
        </thead>
        <tbody>
          {card.rows.map((row, index) => (
            <tr key={row.id}>
              <th scope="row">{index + 1}</th>
              {fields[mode].map(key => {
                const load = key.endsWith("weight");
                const raw = row[key] ?? "";
                return (
                  <td key={key}>
                    <input type="number" disabled={locked}
                      aria-label={`Set ${index + 1} ${labels[key]}${load ? " (" + card.weight_unit + ")" : ""}`}
                      min={load ? 0 : 1} step={load ? "any" : 1}
                      inputMode={load ? "decimal" : "numeric"}
                      value={load && raw !== "" ? Number(Number(raw).toFixed(2)) : raw}
                      onChange={event => update(card.rows.map(item => item === row
                        ? { ...item, [key]: event.target.value } : item))} />
                  </td>
                );
              })}
              {onRemove && (
                <td>
                  <button type="button" disabled={locked} aria-label={`Remove set ${index + 1}`}
                    onClick={() => onRemove(row)}>
                    <X size={16} aria-hidden="true" />
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {card.rows.map((row, index) => (row.duration_seconds != null || row.distance_km != null) && (
        <small key={row.id}>
          Set {index + 1} &middot; {row.duration_seconds != null && `${row.duration_seconds} seconds `}
          {row.distance_km != null && `${row.distance_km} km`}
        </small>
      ))}
      <button className="ironlog-add-set" type="button" disabled={locked}
        onClick={() => update([...card.rows, { id: crypto.randomUUID() }])}>Add another set</button>
    </div>
  );
}
