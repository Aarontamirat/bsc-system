export const TARGET_METRIC_MODES = [
  "PERIODIC",
  "CUMULATIVE_YTD",
  "CUMULATIVE_DELTA",
] as const;
export type TargetMetricMode = (typeof TARGET_METRIC_MODES)[number];
export const TARGET_METRIC_DEFINITIONS: Record<
  TargetMetricMode,
  { label: string; description: string }
> = {
  PERIODIC: {
    label: "Periodic",
    description:
      "Enter each month's value. Selected months are summed, or averaged for percentages.",
  },
  CUMULATIVE_YTD: {
    label: "Cumulative YTD · running totals",
    description:
      "Enter target and actual totals since July. Performance uses the selected month's YTD totals; totals are never added together.",
  },
  CUMULATIVE_DELTA: {
    label: "Cumulative YTD · monthly increments",
    description:
      "Enter each month's increment. Performance compares the sums of targets and actuals from July through the selected month, including for percentage units.",
  },
};

export function normalizeTargetMetricMode(value: unknown): TargetMetricMode {
  if (value === undefined || value === null || value === "") return "PERIODIC";
  if (
    typeof value === "string" &&
    TARGET_METRIC_MODES.includes(value as TargetMetricMode)
  )
    return value as TargetMetricMode;
  throw new Error("Select a valid target metric method.");
}
