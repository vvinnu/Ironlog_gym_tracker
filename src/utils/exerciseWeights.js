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
