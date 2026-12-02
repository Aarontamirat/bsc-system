import {
  FISCAL_MONTHS,
  assertValidFiscalMonthIndex,
  assertValidFiscalYear,
  fiscalRange,
  formatFiscalYearLabel,
  getFiscalMonthIdentifier,
  getFiscalMonthLabel,
  type FiscalMonthIndex,
} from "@/lib/bsc-calculations";

/**
 * Shared period selection for dashboards, reports and exports.
 *
 * A fiscal year runs July -> June. Two selection shapes are supported:
 *
 *  - `range`: an inclusive span of fiscal months inside one fiscal year, used
 *    by consolidated reports;
 *  - `single`: one fiscal month, used by dashboards.
 *
 * Ranges must move *forward* through the fiscal year. A reversed span such as
 * M5 -> M3 is rejected rather than silently wrapped, because wrapping produces
 * an eleven-month report that nobody asked for.
 */

export type MonthRange = {
  fiscalYear: number;
  startMonthIndex: FiscalMonthIndex;
  endMonthIndex: FiscalMonthIndex;
};

export const ALL_FISCAL_MONTH_INDEXES: FiscalMonthIndex[] = FISCAL_MONTHS.map(
  (month) => month.index,
);

export function parseFiscalYear(value: unknown): number | null {
  const parsed = typeof value === "string" ? Number(value) : value;

  if (typeof parsed !== "number" || !Number.isInteger(parsed)) {
    return null;
  }

  if (parsed < 2000 || parsed > 2100) {
    return null;
  }

  return parsed;
}

export function parseFiscalMonthIndex(value: unknown): FiscalMonthIndex | null {
  const parsed = typeof value === "string" ? Number(value) : value;

  if (typeof parsed !== "number" || !Number.isInteger(parsed)) {
    return null;
  }

  if (parsed < 0 || parsed > 11) {
    return null;
  }

  return parsed as FiscalMonthIndex;
}

export type MonthRangeError = { message: string };

/**
 * Validates a month range. Returns an error describing exactly what is wrong
 * instead of throwing, so pages can render an honest message next to the form.
 */
export function validateMonthRange(
  range: MonthRange,
): MonthRangeError | null {
  try {
    assertValidFiscalYear(range.fiscalYear);
    assertValidFiscalMonthIndex(range.startMonthIndex);
    assertValidFiscalMonthIndex(range.endMonthIndex);
  } catch (error) {
    return {
      message: error instanceof Error ? error.message : "Invalid period.",
    };
  }

  if (range.startMonthIndex > range.endMonthIndex) {
    return {
      message: `The reporting period is reversed: ${getFiscalMonthLabel(
        range.fiscalYear,
        range.startMonthIndex,
      )} comes after ${getFiscalMonthLabel(
        range.fiscalYear,
        range.endMonthIndex,
      )}. Choose a start month that falls before the end month.`,
    };
  }

  return null;
}

export function resolveMonthIndexes(range: MonthRange): FiscalMonthIndex[] {
  const error = validateMonthRange(range);

  if (error) {
    throw new Error(error.message);
  }

  return fiscalRange(range.startMonthIndex, range.endMonthIndex);
}

export function isSingleMonthRange(range: MonthRange): boolean {
  return range.startMonthIndex === range.endMonthIndex;
}

export function describeMonthRange(range: MonthRange): string {
  if (isSingleMonthRange(range)) {
    return getFiscalMonthLabel(range.fiscalYear, range.startMonthIndex);
  }

  return `${formatFiscalYearLabel(range.fiscalYear)} · ${getFiscalMonthIdentifier(
    range.fiscalYear,
    range.startMonthIndex,
  )}–${getFiscalMonthIdentifier(range.fiscalYear, range.endMonthIndex)} (${FISCAL_MONTHS[
    range.startMonthIndex
  ].shortName}–${FISCAL_MONTHS[range.endMonthIndex].shortName})`;
}

export function describeMonthSpan(range: MonthRange): string {
  return FISCAL_MONTHS.slice(
    range.startMonthIndex,
    range.endMonthIndex + 1,
  )
    .map((month) => month.shortName)
    .join(", ");
}

/** Fiscal month options for a select control. */
export function fiscalMonthOptions(): {
  value: string;
  label: string;
  index: FiscalMonthIndex;
}[] {
  return FISCAL_MONTHS.map((month) => ({
    value: String(month.index),
    label: `M${month.index + 1} · ${month.longName}`,
    index: month.index,
  }));
}

/** The range covering a whole fiscal year, July through June. */
export function fullFiscalYearRange(fiscalYear: number): MonthRange {
  return {
    fiscalYear,
    startMonthIndex: 0 as FiscalMonthIndex,
    endMonthIndex: 11 as FiscalMonthIndex,
  };
}
