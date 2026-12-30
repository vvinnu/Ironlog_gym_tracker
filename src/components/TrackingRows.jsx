/** Controlled set editor for WorkoutLogger. No network or storage access. */
import { useState } from "react";
import { X } from "lucide-react";
import { changeTrackingUnit, fields, fieldNames, switchMode } from "../utils/trackingModes.js";
import { formatDuration } from "../utils/exerciseWeights.js";
import "./TrackingRows.css";

// A numeric keyboard can enter 130 for 01:30. Keep unfinished text editable.
function TimeInput({ seconds, onChange, ...props }) {
  const [text, setText] = useState(null);
  return (
    <input {...props} inputMode="numeric" placeholder="mm:ss"
      value={text ?? formatDuration(seconds)}
      onFocus={event => event.target.select()}
      onChange={event => {
        const value = event.target.value;
        if (!/^\d{0,10}(:\d{0,2})?$/.test(value)) return;
        setText(value);
        const [minutes, remainder] = value.includes(":")
          ? value.split(":") : [value.slice(0, -2), value.slice(-2)];
        onChange(!minutes && !remainder ? "" : Number(minutes) * 60 + Number(remainder));
      }}
      onBlur={() => setText(null)}
    />
  );
}

// 01. Card-level controls and conflict resolution
/** The parent owns draft rows, gap validation and saving. */
export default function TrackingRows({ card, onChange, onRemove, issues = [], disabled = false }) {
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
          <option value="timed">Weight + Duration</option>
          <option value="shared">Unilateral · Shared weight</option>
          <option value="separate">Unilateral · Separate weights</option>
        </select>
      </label>
      {conflict && (
        <div role="alert">
          <p>{conflict.message} This applies to all sets. Review the values below before replacing them.</p>
          {(conflict.target === "timed" && mode !== "separate") || mode === "timed" ? (
            <button type="button" disabled={disabled}
              onClick={() => selectMode(conflict.target, "confirm")}>Switch mode</button>
          ) : null}
          {mode !== "timed" && (conflict.target !== "timed" || mode === "separate") &&
            ["left", "right", ...(mode === "standard" ? ["both"] : [])].map(choice => (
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
                {fieldNames[key].replace("Left ", "L ").replace("Right ", "R ")}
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
                const invalid = issues.some(issue => issue.index === index && issue.invalid.includes(key));
                const change = value => update(card.rows.map(item => item === row
                  ? { ...item, [key]: value } : item));
                return (
                  <td key={key}>
                    {key === "duration_seconds" ? (
                      <TimeInput seconds={raw} disabled={locked} aria-invalid={invalid}
                        aria-label={`Set ${index + 1} Time (mm:ss)`} onChange={change} />
                    ) : (
                    <input type="number" disabled={locked} aria-invalid={invalid}
                      aria-label={`Set ${index + 1} ${fieldNames[key]}${load ? " (" + card.weight_unit + ")" : ""}`}
                      min={0} step={load ? "any" : 1}
                      inputMode={load ? "decimal" : "numeric"}
                      value={load && raw !== "" ? Number(Number(raw).toFixed(2)) : raw}
                      onChange={event => change(event.target.value)} />
                    )}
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
      {card.rows.map((row, index) => ((mode !== "timed" && row.duration_seconds != null) || row.distance_km != null) && (
        <small key={row.id}>
          Set {index + 1} &middot; {(mode !== "timed" && row.duration_seconds != null) && `${row.duration_seconds} seconds `}
          {row.distance_km != null && `${row.distance_km} km`}
        </small>
      ))}
      <button className="ironlog-add-set" type="button" disabled={locked}
        onClick={() => update([...card.rows, { id: crypto.randomUUID() }])}>Add another set</button>
    </div>
  );
}
