/**
 * IRONLOG — WEIGHT CHART
 * File: src/components/WeightChart.jsx
 * Responsibility: Render the bodyweight trend chart.
 * Dependencies: React, Recharts.
 * Used by: Dashboard.jsx, ProgressPage.jsx.
 * Related: src/components/AppShared.jsx.
 */
import { weightTrend } from "../utils/weightTrends";
import React from "react";
import {
  LineChart,
  CartesianGrid,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

// ============================================================
// 01. BODYWEIGHT CHART
// ============================================================


/**
 * 01.01 - Render morning and bedtime body-weight trends.
 *
 * Converts the chart to the preferred display unit.
 * Missing check-ins remain missing.
 *
 * @param {Object} props
 * @returns {React.ReactElement}
 */
export default function WeightChart({
  data,
  large = false,
  unit = "kg",
  period = "both",
}) {
  // 01.02 - Group entries by measurement date.
  const chart = weightTrend(data,unit,period);
  const showMorning = period !== "bedtime";
  const showBedtime = period !== "morning";

  if (!chart.length) {
    return (
      <div className="chart-empty">
        No check-ins for this selection yet.
      </div>
    );
  }

  return (
    <div className={`chart ${large ? "large" : ""}`}>
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <LineChart data={chart}>
          <CartesianGrid stroke="#252a35" vertical={false} />

          <XAxis
            dataKey="date"
            tickFormatter={date => date.slice(5)}
            minTickGap={10}
            tick={{ fill: "#778091", fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />

          <YAxis
            domain={[min => Math.max(0,min-1), max => max+1]}
            tick={{ fill: "#778091", fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            width={52}
            tickFormatter={value => Number(value).toFixed(1)}
          />

          <Tooltip
            formatter={(value, name) => [
              `${Number(Number(value).toFixed(2))} ${unit}`,
              name === "morning" ? "Morning" : "Bedtime",
            ]}
            labelFormatter={(_label, payload) => {
              const date = payload?.[0]?.payload?.date;
              return date || "";
            }}
            contentStyle={{
              background: "#151923",
              border: "1px solid #303746",
              borderRadius: 10,
              color: "#fff",
            }}
          />

          {showMorning && (
            <Line
              type="monotone"
              dataKey="morning"
              name="morning"
              stroke="#a3e635"
              strokeWidth={2.5}
              dot={{ r: 3 }}
              connectNulls={false}
              isAnimationActive={false}
            />
          )}

          {showBedtime && (
            <Line
              type="monotone"
              dataKey="bedtime"
              name="bedtime"
              stroke="#60a5fa"
              strokeWidth={2.5}
              dot={{ r: 3 }}
              connectNulls={false}
              isAnimationActive={false}
            />
          )}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}