/** Display calculations for bodyweight and recent training volume. */
import { KG_PER_LB } from "./exerciseWeights.js";
import { measurements } from "./workoutCalculations.js";

// 01. Keep absent check-ins out of both the scale and the timeline.
export function validCheckIn(entry) {
  return ["morning","bedtime"].includes(entry.check_in_type) && !!entry.measurement_date &&
    Number.isFinite(+entry.weight_kg) && +entry.weight_kg > 0;
}

export function weightTrend(entries,unit,period) {
  const grouped = new Map();
  for (const entry of entries) {
    if (!validCheckIn(entry) || (period !== "both" && entry.check_in_type !== period)) continue;
    const date = entry.measurement_date;
    const point = grouped.get(date) || {date};
    point[entry.check_in_type] = +entry.weight_kg / (unit === "lbs" ? KG_PER_LB : 1);
    grouped.set(date,point);
  }
  return [...grouped.values()].sort((a,b) => a.date.localeCompare(b.date));
}

// 02. Use a common visible peak instead of a multiple of lifetime volume.
export function volumeBars(workouts) {
  const recent = workouts.slice(0,8).map(workout => {
    let volume = null;
    for (const set of workout.sets || []) {
      for (const [,kg,reps] of measurements(set)) {
        if (kg == null || kg === "" || !Number.isFinite(+kg) || kg < 0 ||
            !Number.isInteger(+reps) || reps <= 0) continue;
        volume = (volume ?? 0) + kg * reps;
      }
    }
    return {workout,volume};
  });
  const peak = Math.max(0,...recent.map(row => row.volume ?? 0));
  return recent.map(row => ({...row,percent:peak && row.volume != null ? row.volume/peak*100 : null}));
}

// 03. Trailing seven calendar days, with one observation per recorded slot.
export function rollingWeights(points) {
  return points.map((point,index)=>{
    const result={...point};
    for (const slot of ["morning","bedtime"]) {
      if (point[slot]==null) continue;
      const values=[];
      for (let i=index;i>=0 && Date.parse(point.date)-Date.parse(points[i].date)<7*86400000;i--) {
        if (points[i][slot]!=null) values.push(points[i][slot]);
      }
      result[slot+"Average"]=values.reduce((sum,v)=>sum+v,0)/values.length;
    }
    return result;
  });
}
