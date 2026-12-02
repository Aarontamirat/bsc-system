import { toDecimal, type DecimalInput } from "@/lib/bsc-calculations";

/** The database stores amounts as DECIMAL(18,4). Reject silent rounding. */
export const MAX_STORED_BSC_VALUE = "99999999999999.9999";

export function storedBscValue(value: DecimalInput, label = "Value") {
  if (value === null || value === undefined || (typeof value === "string" && !value.trim())) {
    throw new Error(`${label} is required.`);
  }
  const decimal = toDecimal(value);
  if (decimal.isNegative()) throw new Error(`${label} cannot be negative.`);
  if (decimal.decimalPlaces() > 4) throw new Error(`${label} must have no more than 4 decimal places.`);
  if (decimal.greaterThan(MAX_STORED_BSC_VALUE)) {
    throw new Error(`${label} cannot exceed ${MAX_STORED_BSC_VALUE}.`);
  }
  return decimal;
}

export function bscValueError(value: DecimalInput, label = "Value"): string | null {
  try {
    storedBscValue(value, label);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : "Enter a valid decimal value.";
  }
}
