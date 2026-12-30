/** 01 - Exercise weight units and conversion (independent of body weight). */
export const DEFAULT_EXERCISE_UNIT = "lbs";
export const KG_PER_LB = 0.45359237;
export function convertWeight(value, from, to) {
  if (value === "" || from === to) return String(value);
  return String(Number((Number(value) * (from === "lbs" ? KG_PER_LB : 1 / KG_PER_LB)).toFixed(2)));
}
export function formatSetWeight(set) {
  const value = set.weight ?? set.weight_kg;
  return value == null ? "—" : `${Number(Number(value).toFixed(2))} ${set.weight_unit || "kg"}`;
}

// 02. History and previous-performance readings
/** Display whole seconds without changing missing measurements into zero. */
export function formatDuration(seconds) {
  if (seconds == null || seconds === "") return "";
  return String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
}

/** Keep missing measurements distinct from actual zero loads. */
export function displayMeasurement(set, metric) {
  const mode = set.tracking_mode || "standard";
  if (metric === "weight" && mode !== "separate") return formatSetWeight(set);
  if (mode === "timed") return formatDuration(set.duration_seconds) || "\u2014";
  if (mode === "standard") return String(set.reps ?? "\u2014");
  return ["left", "right"].map(side => {
    const value = metric === "weight"
      ? formatSetWeight({weight: set[side + "_weight"], weight_unit: set.weight_unit})
      : set[side + "_reps"] ?? "\u2014";
    return (side === "left" ? "L " : "R ") + value;
  }).join(" / ");
}
