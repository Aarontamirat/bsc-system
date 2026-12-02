import type { MeasurementDirection } from "@/generated/prisma/client";

/**
 * Measurement direction vocabulary.
 *
 * Kept dependency-free (the Prisma import is type-only and erased at build
 * time) so the scorecard editor, the import preview and the report column
 * picker can all describe direction without pulling a database client into the
 * browser bundle.
 */

export const MEASUREMENT_DIRECTIONS = [
  "HIGHER_IS_BETTER",
  "LOWER_IS_BETTER",
] as const satisfies readonly MeasurementDirection[];

export type { MeasurementDirection };

export type MeasurementDirectionDefinition = {
  value: MeasurementDirection;
  /** Full label for forms and reports. */
  label: string;
  /** Very short label for dense tables. */
  shortLabel: string;
  /** Symbol used beside a figure in compact views. */
  symbol: "↑" | "↓";
  description: string;
  /** Spellings accepted by the Excel importer. */
  aliases: readonly string[];
};

export const MEASUREMENT_DIRECTION_DEFINITIONS: Record<
  MeasurementDirection,
  MeasurementDirectionDefinition
> = {
  HIGHER_IS_BETTER: {
    value: "HIGHER_IS_BETTER",
    label: "Higher is better",
    shortLabel: "Higher",
    symbol: "↑",
    description:
      "A larger actual value is better: revenue, output, completion or any other measure where more means more.",
    aliases: [
      "higher",
      "higher is better",
      "higher-is-better",
      "higher_is_better",
      "increase",
      "maximise",
      "maximize",
      "more is better",
      "↑",
      "+",
    ],
  },
  LOWER_IS_BETTER: {
    value: "LOWER_IS_BETTER",
    label: "Lower is better",
    shortLabel: "Lower",
    symbol: "↓",
    description:
      "A smaller actual value is better: cost, downtime, waste, turnover or any other measure where less means more.",
    aliases: [
      "lower",
      "lower is better",
      "lower-is-better",
      "lower_is_better",
      "decrease",
      "minimise",
      "minimize",
      "less is better",
      "↓",
      "-",
    ],
  },
};

export const DEFAULT_MEASUREMENT_DIRECTION: MeasurementDirection =
  "HIGHER_IS_BETTER";

export function isMeasurementDirection(
  value: unknown,
): value is MeasurementDirection {
  return (
    typeof value === "string" &&
    (MEASUREMENT_DIRECTIONS as readonly string[]).includes(value)
  );
}

/**
 * Resolves a human-entered direction. The Excel importer must tolerate the
 * spellings a person actually types, so aliases are matched case-insensitively
 * after trimming and collapsing whitespace. Returns null for anything that is
 * not a recognised direction; callers report that rather than guessing.
 */
export function parseMeasurementDirection(
  value: unknown,
): MeasurementDirection | null {
  if (typeof value !== "string") {
    return null;
  }

  const normalized = value.trim().toLocaleLowerCase().replace(/\s+/g, " ");

  if (normalized === "") {
    return null;
  }

  if (isMeasurementDirection(value.trim().toUpperCase())) {
    return value.trim().toUpperCase() as MeasurementDirection;
  }

  for (const definition of Object.values(
    MEASUREMENT_DIRECTION_DEFINITIONS,
  )) {
    if (definition.aliases.includes(normalized)) {
      return definition.value;
    }
  }

  return null;
}

export function measurementDirectionLabel(
  value: MeasurementDirection,
  options: { short?: boolean } = {},
): string {
  const definition = MEASUREMENT_DIRECTION_DEFINITIONS[value];

  return options.short ? definition.shortLabel : definition.label;
}
