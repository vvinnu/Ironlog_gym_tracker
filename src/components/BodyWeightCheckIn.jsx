/**
 * IRONLOG — BODY WEIGHT CHECK-IN
 * File: src/components/BodyWeightCheckIn.jsx
 *
 * Compact morning/bedtime check-in form.
 * Converts display units without changing stored measurements.
 */

import React, { useEffect, useState } from "react";
import { KG_PER_LB } from "../utils/exerciseWeights";
import { Sun, Moon } from "lucide-react";

// 01.01 - Return the current local calendar date.
function localDate() {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offset)
    .toISOString()
    .slice(0, 10);
}

/**
 * 01.02 - Render the compact check-in form.
 *
 * @param {Object} props
 * @returns {React.ReactElement}
 */
export default function BodyWeightCheckIn({
  weights,
  weightUnit,
  setWeightUnit,
  logWeight,
  weightSaving,
}) {
  const [type, setType] = useState("morning");
  const [date, setDate] = useState(localDate);
  const [input, setInput] = useState({value:"",unit:"kg"});
  const weight = !input.value || input.unit === weightUnit ? input.value :
    String(Number((input.value * (weightUnit === "kg" ? KG_PER_LB : 1/KG_PER_LB)).toFixed(4)));

  // 01.03 - Find an existing check-in for the selected slot.
  const existing = weights.find(entry =>
    entry.measurement_date === date &&
    entry.check_in_type === type
  );

  // 01.04 - Populate the form when editing an existing entry.
  useEffect(() => {
    setInput({value:existing?.weight_kg == null ? "" : String(existing.weight_kg),unit:"kg"});
  }, [existing?.id, existing?.weight_kg, date, type]);

  /**
   * 01.06 - Submit the selected check-in.
   */
  async function handleSubmit(event) {
    event.preventDefault();

    await logWeight({weight:input.value,unit:input.unit,date,type});
  }

  return (
    <form className="bw-checkin" onSubmit={handleSubmit}>
      <div className="bw-checkin-top">
        <h3>Weight check-in</h3>

        <div className="bw-unit-toggle">
          {["kg", "lbs"].map(unit => (
            <button
              key={unit}
              type="button"
              aria-pressed={weightUnit === unit}
              className={weightUnit === unit ? "active" : ""}
              onClick={() => setWeightUnit(unit)}
            >
              {unit}
            </button>
          ))}
        </div>
      </div>

      <div className="bw-period-grid">
        <button
          type="button"
          className={type === "morning" ? "active" : ""}
          onClick={() => setType("morning")}
        >
          <Sun size={16} />
          Morning
        </button>

        <button
          type="button"
          className={type === "bedtime" ? "active" : ""}
          onClick={() => setType("bedtime")}
        >
          <Moon size={16} />
          Bedtime
        </button>
      </div>

      <div className="bw-input-grid">
        <label>
          Weight ({weightUnit})
          <input
            type="number"
            inputMode="decimal"
            min="0.1"
            step="any"
            value={weight}
            onChange={event => setInput({value:event.target.value,unit:weightUnit})}
            placeholder="0.0"
            required
          />
        </label>

        <label>
          Date
          <input
            type="date"
            value={date}
            max={localDate()}
            onChange={event => setDate(event.target.value)}
            required
          />
        </label>
      </div>

      <button
        type="submit"
        className="primary full"
        disabled={
          weightSaving ||
          !weight.trim() ||
          !Number.isFinite(Number(weight)) ||
          Number(weight) <= 0 ||
          !date ||
          date > localDate()
        }
      >
        {weightSaving
          ? "Saving..."
          : existing
            ? "Update check-in"
            : "Save check-in"}
      </button>
    </form>
  );
}