import { assertValidFiscalMonthIndex, getAggregationMethod, type DecimalInput } from "@/lib/bsc-calculations";
import { storedBscValue } from "@/lib/bsc-input";
import { normalizeTargetMetricMode, type TargetMetricMode } from "@/lib/target-metric";
import type { UnitOfMeasure } from "@/generated/prisma/client";

/** Rounded endpoints distribute the remainder while conserving the annual target. */
export function initialMonthlyPlan(unit: UnitOfMeasure, annualTarget: DecimalInput, mode: TargetMetricMode, monthIndex: number): string {
  assertValidFiscalMonthIndex(monthIndex);
  getAggregationMethod(unit);
  mode = normalizeTargetMetricMode(mode);
  const target = storedBscValue(annualTarget, "Annual target");
  if (mode === "PERIODIC" && unit === "PERCENT") return target.toFixed(4);
  const endpoint = target.mul(monthIndex + 1).div(12).toDecimalPlaces(4);
  if (mode === "CUMULATIVE_YTD") return endpoint.toFixed(4);
  const previous = target.mul(monthIndex).div(12).toDecimalPlaces(4);
  return endpoint.minus(previous).toFixed(4);
}
