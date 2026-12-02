import type { UnitOfMeasure } from "@/generated/prisma/client";
import { toDecimal } from "@/lib/bsc-calculations";

export function formatDecimalNumber(value: number | string, maximumFractionDigits = 2): string {
  const [whole, fraction] = toDecimal(value).toFixed(maximumFractionDigits).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const tail = fraction?.replace(/0+$/, "");
  return tail ? `${grouped}.${tail}` : grouped;
}

/**
 * Authoritative unit-of-measure catalogue.
 *
 * Everything that needs the list of units, a human label, or unit-aware
 * formatting reads it from here so the UI, the server validation layer, the
 * Excel templates and the reports can never drift apart.
 */
export const UNIT_OF_MEASURE_VALUES = [
  "PERCENT",
  "COUNT",
  "NUMBER",
  "MINUTE",
  "HOUR",
  "ETB",
] as const satisfies readonly UnitOfMeasure[];

export const UNIT_LABELS: Record<UnitOfMeasure, string> = {
  PERCENT: "Percent (%)",
  COUNT: "Count",
  NUMBER: "Number",
  MINUTE: "Minute",
  HOUR: "Hour",
  ETB: "Ethiopian Birr (ETB)",
};

export const UNIT_OPTIONS = UNIT_OF_MEASURE_VALUES.map((value) => ({
  value,
  label: UNIT_LABELS[value],
}));

export function isUnitOfMeasure(value: unknown): value is UnitOfMeasure {
  return (
    typeof value === "string" &&
    (UNIT_OF_MEASURE_VALUES as readonly string[]).includes(value)
  );
}

/**
 * Formats a stored value for display.
 *
 * ETB is an explicitly labelled monetary amount; percentages carry a `%` and
 * the remaining units stay as plain grouped numbers.
 */
export function formatUnitValue(
  value: number | string | null | undefined,
  unit: UnitOfMeasure,
  maximumFractionDigits = 2,
): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "—";
  }

  const formatted = formatDecimalNumber(value, maximumFractionDigits);

  switch (unit) {
    case "PERCENT":
      return `${formatted}%`;
    case "ETB":
      return `ETB ${formatted}`;
    default:
      return formatted;
  }
}
