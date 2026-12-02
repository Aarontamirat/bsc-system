import "server-only";

import type { Workbook } from "exceljs";

import type { UnitOfMeasure } from "@/generated/prisma/client";
import type { TargetMetricMode } from "@/lib/target-metric";
import {
  FISCAL_MONTHS,
  formatFiscalYearLabel,
  getFiscalMonthLabel,
} from "@/lib/bsc-calculations";
import { UNIT_LABELS, UNIT_OF_MEASURE_VALUES } from "@/lib/units";
import {
  DEFAULT_MEASUREMENT_DIRECTION,
  measurementDirectionLabel,
  type MeasurementDirection,
} from "@/lib/measurement";
import {
  CONTEXT_KEYS,
  MONTHLY_COLUMNS,
  STRUCTURE_COLUMNS,
  TEMPLATE_SHEETS,
  type ImportKind,
} from "@/lib/excel/types";
import {
  UPLOAD_LIMITS,
  addContextSheet,
  addExamplesSheet,
  addHeaderRow,
  addInstructionsSheet,
  addListSheet,
  applyDirectionValidation,
  applyNumberValidation,
  applyTargetMetricModeValidation,
  applyUnitValidation,
  createWorkbook,
  setAutoFilter,
  styleMonthColumns,
  styleReferenceColumn,
  writeNumberCell,
  writeTextCell,
} from "@/lib/excel/workbook-utils";

/**
 * Template builders.
 *
 * These are pure formatting functions: the caller has already resolved the
 * actor's permissions and loaded the data, so nothing here touches the
 * database or decides what may be imported.
 */

export type TemplateContext = {
  departmentName: string;
  fiscalYear: number;
  scorecardId: string | null;
};

export type StructureActivityTemplateRow = {
  name: string;
  weight: number;
  unitOfMeasure: UnitOfMeasure;
  /** Optional; blank defaults to higher-is-better. */
  direction?: MeasurementDirection;
  targetMetricMode?: TargetMetricMode;
  annualTarget: number | string;
  baseline: number | string | null;
  remark: string | null;
  /** Department names; the importer resolves them to department IDs. */
  responsibleUnits: string[];
};

export type StructureTemplateInput = TemplateContext & {
  perspectives: {
    name: string;
    weight: number;
    objectives: {
      name: string;
      weight: number;
      activities: StructureActivityTemplateRow[];
    }[];
  }[];
};

export type MonthlyActivityTemplateRow = {
  id: string;
  name: string;
  perspectiveName: string;
  objectiveName: string;
  unitOfMeasure: UnitOfMeasure;
  direction: MeasurementDirection;
  targetMetricMode?: TargetMetricMode;
  weight: number;
  /** Twelve entries, July through June. `null` means "not recorded". */
  monthly: (number | string | null)[];
};

export type MonthlyTemplateInput = TemplateContext & {
  activities: MonthlyActivityTemplateRow[];
  /** Shown when a period is not editable for this actor. */
  restrictionNote?: string;
};

/** Workbook keys are temporary handles used only to link the three sheets. */
const KEY_FORMAT = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/;

export function isValidWorkbookKey(value: string): boolean {
  return KEY_FORMAT.test(value.trim());
}

const COMMON_RULES = [
  "Columns are matched by their header text, so you may reorder or hide columns; do not rename the headers.",
  "Formulas are not accepted anywhere. If a cell shows a formula, copy it and paste it back as a value first.",
  "Blank cells are ignored. Nothing is ever deleted by an import.",
  "Percentages are entered as plain numbers: 80 means 80%.",
  "Use at most 4 decimal places. For values with more than 15 significant digits, format the cell as Text before entering the value so Excel preserves it.",
];

const IMPORT_STRUCTURE_PURPOSE =
  "Importing replaces the whole structure of the target scorecard with the rows in this workbook.";

function contextEntries(
  input: TemplateContext,
): { label: string; value: string }[] {
  return [
    { label: CONTEXT_KEYS.department, value: input.departmentName },
    {
      label: CONTEXT_KEYS.fiscalYear,
      value: `${input.fiscalYear} (${formatFiscalYearLabel(input.fiscalYear)})`,
    },
    {
      label: CONTEXT_KEYS.scorecardId,
      value: input.scorecardId ?? "not yet created",
    },
  ];
}

function unitListText(): string {
  return UNIT_OF_MEASURE_VALUES.map((unit) => `${unit} = ${UNIT_LABELS[unit]}`).join(
    "; ",
  );
}

/* -------------------------------------------------------------------------- */
/* STRUCTURE                                                                  */
/* -------------------------------------------------------------------------- */

export function buildStructureWorkbook(
  input: StructureTemplateInput,
): Workbook {
  const isExample = input.perspectives.length === 0;
  if (isExample) {
    input = {
      ...input,
      perspectives: [
        {
          name: "Example: Service delivery", weight: 100,
          objectives: [{
            name: "Example: Improve service performance", weight: 100,
            activities: [
              { name: "Example: Requests completed", weight: 50, unitOfMeasure: "COUNT",
                direction: "HIGHER_IS_BETTER", annualTarget: 1200, baseline: 900,
                remark: "Replace this example with your actual indicator.", responsibleUnits: [input.departmentName] },
              { name: "Example: Average response time", weight: 50, unitOfMeasure: "HOUR",
                direction: "LOWER_IS_BETTER", annualTarget: 24, baseline: 36,
                remark: "Replace this example with your actual indicator.", responsibleUnits: [input.departmentName] },
            ],
          }],
        },
      ],
    };
  }
  const workbook = createWorkbook();

  addInstructionsSheet(
    workbook,
    `${input.departmentName} — scorecard structure (${formatFiscalYearLabel(
      input.fiscalYear,
    )})`,
    [
      {
        heading: "What this workbook does",
        lines: [
          IMPORT_STRUCTURE_PURPOSE,
          ...(isExample ? ["The data sheets contain editable EXAMPLE rows. Replace their names, weights, units, targets and responsible units with your own data before importing."] : []),
          "If the department has no scorecard for this fiscal year yet, one is created.",
          "If a draft scorecard already exists for this department and fiscal year, its structure is replaced by the rows below — but only when the draft has no monthly plans and no monthly actuals yet.",
        ],
      },
      {
        heading: "Workbook keys",
        lines: [
          "Give every row a unique Key on its own sheet: P1, P2 … for perspectives, O1, O2 … for objectives, A1, A2 … for activities.",
          "The Key columns link the sheets together inside this workbook. They are not stored in the system, so you may renumber them freely as long as the parent references still point at the right row.",
          "An objective's Perspective Key must match a Key on the Perspectives sheet. An activity's Objective Key must match a Key on the Objectives sheet.",
        ],
      },
      {
        heading: "Weights",
        lines: [
          "Weights are percentages greater than 0 and no more than 100.",
          "Perspectives must total no more than 100, objectives inside each perspective no more than 100, and activities inside each objective no more than 100.",
          "A draft may total less than 100 while you are still building it. Validating a scorecard requires every group to total exactly 100.",
        ],
      },
      {
        heading: "Units and values",
        lines: [
          `Unit of Measure must be one of: ${unitListText()}.`,
          "ETB is the Ethiopian Birr. Amounts are recorded in birr exactly as entered — the system performs no currency conversion.",
          "Annual Target and Baseline are plain numbers. Baseline may be left blank, which is recorded as 0.",
          "Responsible Units accepts semicolon-separated names, for example Sales; Marketing. Matching names link to departments; unmatched or ambiguous names are preserved as written with a warning.",
        ],
      },
      {
        heading: "Measurement direction",
        lines: [
          'Direction says whether a higher or a lower actual value is better. Use "Higher is better" for revenue, output or completion, and "Lower is better" for cost, downtime, waste or turnover.',
          "Direction is optional. A blank cell means Higher is better, which is how every indicator behaved before direction existed.",
          "For a lower-is-better indicator, achievement is the plan divided by the actual, capped at 100%. A zero actual is the best possible result and scores 100%.",
        ],
      },
      { heading: "Target metric method", lines: ["PERIODIC (or blank): enter monthly values; percentages are averaged over selected months.", "CUMULATIVE_YTD: enter running target and actual totals since July. The period-end snapshot is used, never the sum of snapshots.", "CUMULATIVE_DELTA: enter monthly increments. Targets and actuals are summed from July through the period end, including percentage units."] },
      { heading: "General rules", lines: COMMON_RULES },
    ],
  );

  addContextSheet(workbook, contextEntries(input));
  addListSheet(workbook);

  const perspectiveKeys = input.perspectives.map((_, index) => `P${index + 1}`);
  const objectiveKeys: string[][] = [];
  const activityKeys: string[][][] = [];

  let objectiveCounter = 0;
  let activityCounter = 0;

  input.perspectives.forEach((perspective) => {
    objectiveKeys.push(
      perspective.objectives.map(() => `O${(objectiveCounter += 1)}`),
    );
  });

  input.perspectives.forEach((perspective) => {
    activityKeys.push(
      perspective.objectives.map((objective) =>
        objective.activities.map(() => `A${(activityCounter += 1)}`),
      ),
    );
  });

  /* Perspectives */
  const perspectivesSheet = workbook.addWorksheet(TEMPLATE_SHEETS.perspectives);
  addHeaderRow(
    perspectivesSheet,
    [
      STRUCTURE_COLUMNS.perspectiveKey,
      STRUCTURE_COLUMNS.perspectiveName,
      STRUCTURE_COLUMNS.perspectiveWeight,
    ],
    [14, 46, 14],
  );

  input.perspectives.forEach((perspective, index) => {
    const row = index + 2;

    writeTextCell(perspectivesSheet, row, 1, perspectiveKeys[index]);
    writeTextCell(perspectivesSheet, row, 2, perspective.name);
    writeNumberCell(perspectivesSheet, row, 3, perspective.weight);
  });

  const perspectiveRows = input.perspectives.length + 1;

  applyNumberValidation(
    perspectivesSheet,
    3,
    perspectiveRows + UPLOAD_LIMITS.validationHeadroom,
    {
      min: 0.0001,
      max: 100,
      title: "Perspective weight",
      prompt: "Greater than 0 and no more than 100. Siblings total at most 100.",
    },
  );
  setAutoFilter(perspectivesSheet, 3);

  /* Objectives */
  const objectivesSheet = workbook.addWorksheet(TEMPLATE_SHEETS.objectives);
  addHeaderRow(
    objectivesSheet,
    [
      STRUCTURE_COLUMNS.objectiveKey,
      STRUCTURE_COLUMNS.objectiveParentKey,
      STRUCTURE_COLUMNS.objectiveName,
      STRUCTURE_COLUMNS.objectiveWeight,
    ],
    [14, 18, 46, 14],
  );

  let objectiveRow = 1;

  input.perspectives.forEach((perspective, perspectiveIndex) => {
    perspective.objectives.forEach((objective, objectiveIndex) => {
      objectiveRow += 1;

      writeTextCell(
        objectivesSheet,
        objectiveRow,
        1,
        objectiveKeys[perspectiveIndex][objectiveIndex],
      );
      writeTextCell(
        objectivesSheet,
        objectiveRow,
        2,
        perspectiveKeys[perspectiveIndex],
      );
      writeTextCell(objectivesSheet, objectiveRow, 3, objective.name);
      writeNumberCell(objectivesSheet, objectiveRow, 4, objective.weight);
    });
  });

  applyNumberValidation(
    objectivesSheet,
    4,
    objectiveRow + UPLOAD_LIMITS.validationHeadroom,
    {
      min: 0.0001,
      max: 100,
      title: "Objective weight",
      prompt: "Greater than 0 and no more than 100. Siblings total at most 100.",
    },
  );
  setAutoFilter(objectivesSheet, 4);

  /* Activities */
  const activitiesSheet = workbook.addWorksheet(TEMPLATE_SHEETS.activities);
  addHeaderRow(
    activitiesSheet,
    [
      STRUCTURE_COLUMNS.activityKey,
      STRUCTURE_COLUMNS.activityParentKey,
      STRUCTURE_COLUMNS.activityName,
      STRUCTURE_COLUMNS.activityWeight,
      STRUCTURE_COLUMNS.activityUnit,
      STRUCTURE_COLUMNS.activityDirection,
      STRUCTURE_COLUMNS.activityTarget,
      STRUCTURE_COLUMNS.activityBaseline,
      STRUCTURE_COLUMNS.activityResponsibleUnits,
      STRUCTURE_COLUMNS.activityRemark,
      STRUCTURE_COLUMNS.activityTargetMetricMode,
    ],
    [14, 16, 44, 12, 20, 18, 16, 14, 34, 30, 25],
  );

  const activityUnitByRow: UnitOfMeasure[] = [];
  let activityRow = 1;

  input.perspectives.forEach((perspective, perspectiveIndex) => {
    perspective.objectives.forEach((objective, objectiveIndex) => {
      objective.activities.forEach((activity, activityIndex) => {
        activityRow += 1;

        writeTextCell(
          activitiesSheet,
          activityRow,
          1,
          activityKeys[perspectiveIndex][objectiveIndex][activityIndex],
        );
        writeTextCell(
          activitiesSheet,
          activityRow,
          2,
          objectiveKeys[perspectiveIndex][objectiveIndex],
        );
        writeTextCell(activitiesSheet, activityRow, 3, activity.name);
        writeNumberCell(activitiesSheet, activityRow, 4, activity.weight);
        writeTextCell(activitiesSheet, activityRow, 5, activity.unitOfMeasure);
        writeTextCell(
          activitiesSheet,
          activityRow,
          6,
          measurementDirectionLabel(
            activity.direction ?? DEFAULT_MEASUREMENT_DIRECTION,
          ),
        );
        writeNumberCell(
          activitiesSheet,
          activityRow,
          7,
          activity.annualTarget,
          activity.unitOfMeasure,
        );
        writeNumberCell(
          activitiesSheet,
          activityRow,
          8,
          activity.baseline,
          activity.unitOfMeasure,
        );
        writeTextCell(
          activitiesSheet,
          activityRow,
          9,
          activity.responsibleUnits.join("; "),
        );
        writeTextCell(activitiesSheet, activityRow, 10, activity.remark);
        writeTextCell(activitiesSheet, activityRow, 11, activity.targetMetricMode ?? "PERIODIC");

        activityUnitByRow[activityRow] = activity.unitOfMeasure;
      });
    });
  });

  const activityLastRow = Math.max(activityRow, 1);
  const activityValidatedRows = Math.min(
    activityLastRow + UPLOAD_LIMITS.validationHeadroom,
    UPLOAD_LIMITS.maxValidatedRows,
  );

  applyNumberValidation(activitiesSheet, 4, activityValidatedRows, {
    min: 0.0001,
    max: 100,
    title: "Activity weight",
    prompt: "Greater than 0 and no more than 100. Siblings total at most 100.",
  });
  applyUnitValidation(activitiesSheet, 5, activityValidatedRows);
  applyDirectionValidation(activitiesSheet, 6, activityValidatedRows);
  applyTargetMetricModeValidation(
    activitiesSheet,
    11,
    Math.max(activityLastRow, activityValidatedRows),
  );

  for (let row = 2; row <= activityLastRow; row += 1) {
    const unit = activityUnitByRow[row];

    if (unit === "ETB") {
      activitiesSheet.getCell(row, 7).numFmt = "#,##0.00";
      activitiesSheet.getCell(row, 8).numFmt = "#,##0.00";
    }
  }

  setAutoFilter(activitiesSheet, 11);

  addExamplesSheet(
    workbook,
    "Worked example — scorecard structure",
    [
      "Sheet",
      "Key",
      "Parent key",
      "Name",
      "Weight %",
      "Unit of Measure",
      "Direction",
      "Annual Target",
      "Baseline",
      "Responsible Units",
      "Remark",
    ],
    [
      [
        "Perspectives",
        "P1",
        "",
        "Financial",
        40,
        "",
        "",
        "",
        "",
        "",
        "",
      ],
      [
        "Objectives",
        "O1",
        "P1",
        "Control operating cost",
        100,
        "",
        "",
        "",
        "",
        "",
        "",
      ],
      [
        "Activities",
        "A1",
        "O1",
        "Operating cost per month",
        100,
        "ETB",
        "Lower is better",
        120000,
        150000,
        "Finance; Operations",
        "Cost below plan is better.",
      ],
      [
        "Activities",
        "A2",
        "O1",
        "Revenue collected",
        0,
        "ETB",
        "Higher is better",
        250000,
        200000,
        "Sales",
        "Only use A2 if it belongs to a separate objective.",
      ],
    ],
    [
      "The example rows above show how the three sheets link: an activity's Objective Key must match a Key on the Objectives sheet, and an objective's Perspective Key must match a Key on the Perspectives sheet.",
      "Weights in the example are illustrative. Each group you actually import must total no more than 100, and exactly 100 to validate.",
    ],
  );

  return workbook;
}

/* -------------------------------------------------------------------------- */
/* PLANS AND ACTUALS                                                          */
/* -------------------------------------------------------------------------- */

function monthHeaders(fiscalYear: number): string[] {
  return FISCAL_MONTHS.map((month) =>
    getFiscalMonthLabel(fiscalYear, month.index),
  );
}

function buildMonthlyWorkbook(
  input: MonthlyTemplateInput,
  kind: Extract<ImportKind, "plans" | "actuals">,
): Workbook {
  const workbook = createWorkbook();
  const isPlans = kind === "plans";
  const sheetName = isPlans ? TEMPLATE_SHEETS.plans : TEMPLATE_SHEETS.actuals;
  const valueWord = isPlans ? "planned" : "actual";

  addInstructionsSheet(
    workbook,
    `${input.departmentName} — monthly ${isPlans ? "plans" : "actuals"} (${formatFiscalYearLabel(
      input.fiscalYear,
    )})`,
    [
      {
        heading: "What this workbook does",
        lines: [
          isPlans
            ? "Loads monthly planned values for the activities below. Only administrators can change plans."
            : "Loads monthly actual values for the activities below. Imported values only fill months that have no recorded actual yet. A month that already has a value is skipped and reported — an import never overwrites a recorded actual, even when an administrator runs it.",
          "The months run July through June. Each column header names the fiscal month (for example M1) and the calendar month it falls in.",
        ],
      },
      {
        heading: "Matching rows",
        lines: [
          "The Activity ID column identifies the activity. Do not change it — it is filled in from the system and every row is matched on it.",
          "The Activity, Perspective, Objective, Unit, Direction and Weight columns are reference information. They are ignored on import.",
          "You may delete rows you do not want to load. A row with no values in any month column is skipped.",
        ],
      },
      {
        heading: "Entering values",
        lines: [
          `Leave a month blank to leave it untouched. A blank cell never changes or clears a stored ${valueWord} value.`,
          isPlans
            ? "A new value replaces the stored plan for that activity and month."
            : "If the month already has a recorded value, that field is skipped and listed in the import result. To change a recorded actual, an administrator must correct it in the application, where the change is written to the audit trail.",
          "Enter 0 deliberately: a stored zero is a real entry, and for actuals it locks the field exactly like any other number.",
          `A value formatted as a percentage is read as the percentage it displays: a cell showing 80% is imported as 80.`,
        ],
      },
      {
        heading: "Limits",
        lines: [
          "Values must be finite, non-negative numbers. Currency amounts are in Ethiopian Birr (ETB) and are never converted.",
          `A single upload may carry at most ${UPLOAD_LIMITS.maxImportRows} rows.`,
        ],
      },
      ...(input.restrictionNote
        ? [
            {
              heading: "Note",
              lines: [input.restrictionNote],
            },
          ]
        : []),
      { heading: "Target metric method", lines: ["Follow the Target Metric Method reference column for each activity; changing it in this workbook does not change the saved activity.", "CUMULATIVE_YTD: each month is the running total since July. CUMULATIVE_DELTA: each month is an increment added to earlier months.", "The selected period end determines the YTD total. Missing required actuals receive no credit."] },
      { heading: "General rules", lines: COMMON_RULES },
    ],
  );

  addContextSheet(workbook, contextEntries(input));

  const sheet = workbook.addWorksheet(sheetName);
  const headers = [
    MONTHLY_COLUMNS.activityId,
    MONTHLY_COLUMNS.activityName,
    MONTHLY_COLUMNS.perspective,
    MONTHLY_COLUMNS.objective,
    MONTHLY_COLUMNS.unit,
    MONTHLY_COLUMNS.direction,
    MONTHLY_COLUMNS.weight,
    ...monthHeaders(input.fiscalYear),
  ];

  if (!isPlans) {
    headers.push(MONTHLY_COLUMNS.recorded);
  }
  headers.push(MONTHLY_COLUMNS.targetMetricMode);

  addHeaderRow(sheet, headers, [
    34, 40, 24, 28, 12, 18, 12,
    ...FISCAL_MONTHS.map(() => 13),
    ...(isPlans ? [] : [26]),
    25,
  ]);

  const firstMonthColumn = 8;
  const lastMonthColumn = firstMonthColumn + 11;
  /** Row-indexed (1-based) unit of measure, for currency formatting. */
  const unitByRow: (string | null)[] = [];

  input.activities.forEach((activity, index) => {
    const row = index + 2;

    unitByRow[row] = activity.unitOfMeasure;

    writeTextCell(sheet, row, 1, activity.id);
    writeTextCell(sheet, row, 2, activity.name);
    writeTextCell(sheet, row, 3, activity.perspectiveName);
    writeTextCell(sheet, row, 4, activity.objectiveName);
    writeTextCell(sheet, row, 5, activity.unitOfMeasure);
    writeTextCell(sheet, row, 6, measurementDirectionLabel(activity.direction));
    writeNumberCell(sheet, row, 7, activity.weight);
    writeTextCell(sheet, row, lastMonthColumn + (isPlans ? 1 : 2), activity.targetMetricMode ?? "PERIODIC");

    activity.monthly.forEach((value, monthIndex) => {
      writeNumberCell(
        sheet,
        row,
        firstMonthColumn + monthIndex,
        value,
        activity.unitOfMeasure,
      );
    });

    if (!isPlans) {
      const recorded = activity.monthly
        .map((value, monthIndex) =>
          value === null
            ? null
            : FISCAL_MONTHS[monthIndex].shortName,
        )
        .filter((label): label is string => label !== null);

      writeTextCell(
        sheet,
        row,
        lastMonthColumn + 1,
        recorded.length > 0 ? recorded.join(", ") : null,
      );
    }
  });

  const lastDataRow = input.activities.length + 1;

  styleReferenceColumn(sheet, 1, lastDataRow);
  styleMonthColumns(sheet, firstMonthColumn, lastMonthColumn, lastDataRow, unitByRow);

  const validatedRows = Math.min(
    lastDataRow + UPLOAD_LIMITS.validationHeadroom,
    UPLOAD_LIMITS.maxValidatedRows,
  );

  // The same rule applies to every month column.
  for (
    let column = firstMonthColumn;
    column <= lastMonthColumn;
    column += 1
  ) {
    applyNumberValidation(sheet, column, validatedRows, {
      min: 0,
      max: Number.MAX_SAFE_INTEGER,
      title: "Monthly value",
      prompt: "A non-negative number. Leave blank to leave the month untouched.",
    });
  }

  applyDirectionValidation(sheet, 6, validatedRows);

  setAutoFilter(sheet, lastMonthColumn);

  addExamplesSheet(
    workbook,
    `Worked example — monthly ${isPlans ? "plans" : "actuals"}`,
    [
      "Activity ID",
      "Activity",
      "Unit",
      "Direction",
      "Weight %",
      "M1 (Jul)",
      "M2 (Aug)",
      "M3 (Sep)",
      "M4 (Oct)",
      "M5 (Nov)",
      "M6 (Dec)",
      "M7 (Jan)",
      "M8 (Feb)",
      "M9 (Mar)",
      "M10 (Apr)",
      "M11 (May)",
      "M12 (Jun)",
      ...(isPlans ? [] : ["Already recorded"]),
    ],
    [
      [
        "(your activity id)",
        "Operating cost per month",
        "ETB",
        "Lower is better",
        25,
        120000,
        120000,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        ...(isPlans ? [] : ["M1 (Jul), M2 (Aug)"]),
      ],
      [
        "(your activity id)",
        "Revenue collected",
        "ETB",
        "Higher is better",
        40,
        250000,
        null,
        260000,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        ...(isPlans ? [] : []),
      ],
    ],
    [
      "A blank month cell leaves that month untouched, so partial months are normal: an actuals file is usually filled in month by month as figures come in.",
      "The Activity ID on your real file is filled in from the scorecard; it is the only column used to match a row back to an activity.",
      ...(isPlans
        ? []
        : [
            "The Already recorded column lists the months that already have a value. Importing a value for one of those months is skipped, not applied.",
          ]),
    ],
  );

  return workbook;
}

export function buildPlansWorkbook(input: MonthlyTemplateInput): Workbook {
  return buildMonthlyWorkbook(input, "plans");
}

export function buildActualsWorkbook(input: MonthlyTemplateInput): Workbook {
  return buildMonthlyWorkbook(input, "actuals");
}

/** Filename offered when a template is downloaded. */
export function templateFileName(
  kind: ImportKind,
  input: TemplateContext,
): string {
  const slug = input.departmentName
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();

  return `${kind}-${slug || "scorecard"}-fy${input.fiscalYear}.xlsx`;
}
