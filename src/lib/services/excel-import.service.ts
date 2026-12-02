import "server-only";
import { bscValueError } from "@/lib/bsc-input";
import { toDecimal } from "@/lib/bsc-calculations";

import type { Workbook } from "exceljs";

import { type UnitOfMeasure } from "@/generated/prisma/client";
import { normalizeTargetMetricMode, type TargetMetricMode } from "@/lib/target-metric";
import type { MeasurementDirection } from "@/generated/prisma/client";
import { lockScorecard } from "@/lib/services/scorecard-write";
import { prisma } from "@/lib/prisma";
import {
  FISCAL_MONTHS,
  formatFiscalYearLabel,
  getCurrentFiscalYear,
  isDraftWeightTotalValid,
  isFinalWeightTotalValid,
  type FiscalMonthIndex,
} from "@/lib/bsc-calculations";
import { ALL_FISCAL_MONTH_INDEXES } from "@/lib/reporting";
import { UNIT_OF_MEASURE_VALUES, isUnitOfMeasure } from "@/lib/units";
import {
  DEFAULT_MEASUREMENT_DIRECTION,
  parseMeasurementDirection,
} from "@/lib/measurement";
import type { MonthlyValueInput } from "@/lib/monthly-data-types";
import {
  ScorecardServiceError,
  type ScorecardActor,
} from "@/lib/services/scorecard-errors";
import {
  assertCanEditDepartment,
  assertCanViewDepartment,
  assertCanCreateDepartmentScorecard,
  resolveDepartmentScope,
  type DepartmentScope,
} from "@/lib/department-scope";
import {
  evaluateScorecard,
  loadScorecardsForEvaluation,
  type EvaluatedScorecard,
  type LoadedScorecard,
} from "@/lib/services/scorecard-evaluation";
import {
  saveMonthlyActuals,
  saveMonthlyPlans,
} from "@/lib/services/monthly-data.service";
import { validateScorecardWeights } from "@/lib/services/scorecard.service";
import {
  MONTHLY_COLUMNS,
  STRUCTURE_COLUMNS,
  TEMPLATE_SHEETS,
  type ImportConflict,
  type ImportIssue,
  type ImportKind,
  type ImportOptionsDto,
  type ImportOutcome,
  type ImportPreview,
  type ImportScorecardOption,
  type ImportTarget,
} from "@/lib/excel/types";
import {
  ImportFormatError,
  SheetTable,
  assertLooksLikeXlsx,
  assertRowBudget,
  assertUploadSize,
  loadWorkbook,
  parseMonthColumnHeader,
  readWorkbookContext,
  type ParsedRow,
} from "@/lib/excel/parsing";
import { UPLOAD_LIMITS, workbookToBuffer } from "@/lib/excel/workbook-utils";
import {
  buildActualsWorkbook,
  buildPlansWorkbook,
  buildStructureWorkbook,
  isValidWorkbookKey,
  templateFileName,
  type MonthlyActivityTemplateRow,
  type StructureTemplateInput,
} from "@/lib/excel/templates";

/**
 * Administrator Excel import.
 *
 * Three separate workflows — scorecard structure, monthly plans, monthly
 * actuals — sharing one promise: an uploaded workbook is *input*, never
 * authority. Every target is resolved from the server-side department scope,
 * every activity is matched against the selected scorecard's own activities,
 * and the writes are delegated to the same services the on-screen editors use,
 * so an import can never exceed the rules that govern a typed edit.
 */

const MAX_REPORTED_ISSUES = 200;

/* -------------------------------------------------------------------------- */
/* SHARED HELPERS                                                             */
/* -------------------------------------------------------------------------- */

class IssueCollector {
  private readonly collected: ImportIssue[] = [];

  add(
    sheet: string,
    row: number | null,
    field: string | null,
    value: string | null,
    reason: string,
  ): void {
    this.collected.push({ sheet, row, field, value, reason });
  }

  addAll(issues: ImportIssue[]): void {
    this.collected.push(...issues);
  }

  get hasErrors(): boolean {
    return this.collected.length > 0;
  }

  get all(): ImportIssue[] {
    return this.collected;
  }
}

function normalizeName(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

/** Weights are stored with four decimal places; match that before comparing. */
function roundWeight(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function formatPercent(value: number): string {
  return `${Math.round(value * 10000) / 10000}%`;
}

function describeMonth(monthIndex: number): string {
  return `${FISCAL_MONTHS[monthIndex].longName} (M${monthIndex + 1})`;
}

async function requireImportScope(
  actor: ScorecardActor,
): Promise<DepartmentScope> {
  return resolveDepartmentScope(actor);
}

/**
 * Reads the upload and cross-checks its context block against the selected
 * target. The context block is not trusted — it exists to catch the common
 * mistake of applying one scorecard's export to another.
 */
async function openUpload(
  file: { name: string; bytes: ArrayBuffer },
  expected: { departmentName: string; fiscalYear: number },
  issues: IssueCollector,
): Promise<{ workbook: Workbook; notes: string[] } | null> {
  try {
    assertUploadSize(file.bytes.byteLength);
    assertLooksLikeXlsx(new Uint8Array(file.bytes), file.name);

    const workbook = await loadWorkbook(file.bytes);

    assertRowBudget(workbook);

    const notes: string[] = [];
    const context = readWorkbookContext(workbook);

    if (!context) {
      notes.push(
        "This workbook has no Context sheet, so it was not produced by the template download. The department and fiscal year come from the selection above.",
      );

      return { workbook, notes };
    }

    if (
      context.fiscalYear !== null &&
      context.fiscalYear !== expected.fiscalYear
    ) {
      issues.add(
        TEMPLATE_SHEETS.context,
        null,
        "Fiscal year",
        String(context.fiscalYear),
        `This workbook was generated for ${formatFiscalYearLabel(
          context.fiscalYear,
        )}, but you are importing into ${formatFiscalYearLabel(
          expected.fiscalYear,
        )}. Download the template for the correct fiscal year.`,
      );

      return null;
    }

    if (
      context.department &&
      context.department.trim().toLowerCase() !==
        expected.departmentName.trim().toLowerCase()
    ) {
      issues.add(
        TEMPLATE_SHEETS.context,
        null,
        "Department",
        context.department,
        `This workbook was generated for "${context.department}", but you are importing into "${expected.departmentName}". Download the template for the correct department.`,
      );

      return null;
    }

    notes.push(
      `Checked against the workbook's Context sheet: ${
        context.department ?? "unknown department"
      }, ${formatFiscalYearLabel(expected.fiscalYear)}.`,
    );

    return { workbook, notes };
  } catch (error) {
    if (error instanceof ImportFormatError) {
      issues.add("Workbook", null, null, file.name, error.message);

      return null;
    }

    throw error;
  }
}

function readKey(
  row: ParsedRow,
  header: string,
  sheet: string,
  issues: IssueCollector,
): string | null {
  const key = row.text(header, { required: true, maxLength: 32 });

  if (row.issues.length > 0) {
    issues.addAll(row.issues);
    return null;
  }

  if (!key) {
    return null;
  }

  if (!isValidWorkbookKey(key)) {
    issues.add(
      sheet,
      row.rowNumber,
      header,
      key,
      "A key must start with a letter and use only letters, digits, hyphens or underscores, for example P1 or A-12.",
    );

    return null;
  }

  return key.trim();
}

function readWeight(
  row: ParsedRow,
  header: string,
  sheet: string,
  issues: IssueCollector,
): number | null {
  const weight = row.number(header, { required: true });

  if (row.issues.length > 0) {
    issues.addAll(row.issues);
    return null;
  }

  if (weight === null) {
    return null;
  }

  if (!(weight > 0) || weight > 100 || bscValueError(weight, "Weight")) {
    issues.add(
      sheet,
      row.rowNumber,
      header,
      String(weight),
      bscValueError(weight, "Weight") ?? "Weight must be greater than 0 and no more than 100.",
    );

    return null;
  }

  return roundWeight(weight);
}

function checkGroupTotal(
  issues: IssueCollector,
  sheet: string,
  label: string,
  total: number,
  rows: number[],
  requireExact: boolean,
): void {
  const rounded = roundWeight(total);

  if (rounded > 0 && !isDraftWeightTotalValid(rounded)) {
    issues.add(
      sheet,
      rows[0] ?? null,
      "Weight %",
      formatPercent(rounded),
      `The ${label} in this workbook total ${formatPercent(
        rounded,
      )}, which is more than 100%. Reduce the weights so they total no more than 100.`,
    );

    return;
  }

  if (requireExact && rounded > 0 && !isFinalWeightTotalValid(rounded)) {
    issues.add(
      sheet,
      rows[0] ?? null,
      "Weight %",
      formatPercent(rounded),
      `The ${label} in this workbook total ${formatPercent(
        rounded,
      )}, but validating a scorecard requires every group to total exactly 100%.`,
    );
  }
}

/* -------------------------------------------------------------------------- */
/* STRUCTURE                                                                  */
/* -------------------------------------------------------------------------- */

type ParsedActivity = {
  name: string;
  weight: number;
  unitOfMeasure: UnitOfMeasure;
  /**
   * Whether a higher or a lower actual is better. A workbook without a
   * Direction column (or with a blank cell) keeps the long-standing
   * higher-is-better behaviour.
   */
  direction: MeasurementDirection;
  targetMetricMode: TargetMetricMode;
  annualTarget: string;
  baseline: string;
  remark: string | null;
  /** Department names exactly as written in the workbook. */
  responsibleUnits: string[];
  /** Filled in by `resolveResponsibleDepartments`. */
  responsibleDepartmentIds: string[];
  responsibleUnitLabels: string[];
  row: number;
};

type ParsedObjective = {
  name: string;
  weight: number;
  row: number;
  activities: ParsedActivity[];
};

type ParsedPerspective = {
  name: string;
  weight: number;
  row: number;
  objectives: ParsedObjective[];
};

type ParsedStructure = {
  perspectives: ParsedPerspective[];
};

type StructurePlan = {
  kind: "structure";
  mode: "create" | "replace";
  scorecardId: string | null;
  departmentId: string;
  departmentName: string;
  fiscalYear: number;
  structure: ParsedStructure;
  validateAfterImport: boolean;
};

type MonthlyPlan = {
  kind: "plans" | "actuals";
  scorecardId: string;
  departmentId: string;
  departmentName: string;
  fiscalYear: number;
  values: MonthlyValueInput[];
  created: number;
  updated: number;
  unchanged: number;
  skipped: number;
  skippedDetails: ImportConflict[];
  conflicts: ImportConflict[];
};

type Plan = StructurePlan | MonthlyPlan;

type Analysis = {
  preview: ImportPreview;
  plan: Plan | null;
};

function parseStructureWorkbook(
  workbook: Workbook,
  validateAfterImport: boolean,
  issues: IssueCollector,
): ParsedStructure | null {
  const perspectivesName = TEMPLATE_SHEETS.perspectives;
  const objectivesName = TEMPLATE_SHEETS.objectives;
  const activitiesName = TEMPLATE_SHEETS.activities;

  let perspectivesTable: SheetTable;
  let objectivesTable: SheetTable;
  let activitiesTable: SheetTable;

  try {
    perspectivesTable = SheetTable.from(workbook, perspectivesName);
    perspectivesTable.requireHeaders([
      STRUCTURE_COLUMNS.perspectiveKey,
      STRUCTURE_COLUMNS.perspectiveName,
      STRUCTURE_COLUMNS.perspectiveWeight,
    ]);

    objectivesTable = SheetTable.from(workbook, objectivesName);
    objectivesTable.requireHeaders([
      STRUCTURE_COLUMNS.objectiveKey,
      STRUCTURE_COLUMNS.objectiveParentKey,
      STRUCTURE_COLUMNS.objectiveName,
      STRUCTURE_COLUMNS.objectiveWeight,
    ]);

    activitiesTable = SheetTable.from(workbook, activitiesName);
    activitiesTable.requireHeaders([
      STRUCTURE_COLUMNS.activityKey,
      STRUCTURE_COLUMNS.activityParentKey,
      STRUCTURE_COLUMNS.activityName,
      STRUCTURE_COLUMNS.activityWeight,
      STRUCTURE_COLUMNS.activityUnit,
    ]);
  } catch (error) {
    if (error instanceof ImportFormatError) {
      issues.add("Workbook", null, null, null, error.message);

      return null;
    }

    throw error;
  }

  const structure: ParsedStructure = { perspectives: [] };

  /* --- Perspectives ------------------------------------------------------ */

  const perspectiveIndexByKey = new Map<string, number>();
  const perspectiveNames = new Map<string, number>();

  perspectivesTable.eachRow((row) => {
    if (row.issues.length > 0) {
      issues.addAll(row.issues);
      return;
    }

    const before = issues.all.length;
    const key = readKey(
      row,
      STRUCTURE_COLUMNS.perspectiveKey,
      perspectivesName,
      issues,
    );
    const name = row.text(STRUCTURE_COLUMNS.perspectiveName, {
      required: true,
      maxLength: 150,
    });
    const weight = readWeight(
      row,
      STRUCTURE_COLUMNS.perspectiveWeight,
      perspectivesName,
      issues,
    );

    issues.addAll(row.issues);

    if (!key || !name || weight === null || issues.all.length > before) {
      return;
    }

    const normalized = normalizeName(name);
    const duplicateKeyRow = perspectiveIndexByKey.has(key.toLowerCase())
      ? structure.perspectives[perspectiveIndexByKey.get(key.toLowerCase())!].row
      : null;
    const duplicateNameRow = perspectiveNames.get(normalized.toLowerCase());

    if (duplicateKeyRow !== null) {
      issues.add(
        perspectivesName,
        row.rowNumber,
        STRUCTURE_COLUMNS.perspectiveKey,
        key,
        `The key "${key}" is already used on row ${duplicateKeyRow}. Every key must be unique within its sheet.`,
      );

      return;
    }

    if (duplicateNameRow !== undefined) {
      issues.add(
        perspectivesName,
        row.rowNumber,
        STRUCTURE_COLUMNS.perspectiveName,
        normalized,
        `A perspective named "${normalized}" already appears on row ${duplicateNameRow}. A scorecard cannot contain two perspectives with the same name.`,
      );

      return;
    }

    perspectiveIndexByKey.set(key.toLowerCase(), structure.perspectives.length);
    perspectiveNames.set(normalized.toLowerCase(), row.rowNumber);
    structure.perspectives.push({
      name: normalized,
      weight,
      row: row.rowNumber,
      objectives: [],
    });
  });

  /* --- Objectives -------------------------------------------------------- */

  type ObjectiveTarget = { perspectiveIndex: number; objectiveIndex: number };

  const objectiveTargets = new Map<string, ObjectiveTarget>();
  const objectiveNamesByPerspective = new Map<number, Map<string, number>>();

  objectivesTable.eachRow((row) => {
    if (row.issues.length > 0) {
      issues.addAll(row.issues);
      return;
    }

    const before = issues.all.length;
    const key = readKey(
      row,
      STRUCTURE_COLUMNS.objectiveKey,
      objectivesName,
      issues,
    );
    const parentKey = readKey(
      row,
      STRUCTURE_COLUMNS.objectiveParentKey,
      objectivesName,
      issues,
    );
    const name = row.text(STRUCTURE_COLUMNS.objectiveName, {
      required: true,
      maxLength: 200,
    });
    const weight = readWeight(
      row,
      STRUCTURE_COLUMNS.objectiveWeight,
      objectivesName,
      issues,
    );

    issues.addAll(row.issues);

    if (!key || !parentKey || !name || weight === null) {
      return;
    }

    if (issues.all.length > before) {
      return;
    }

    const duplicateTarget = objectiveTargets.get(key.toLowerCase());

    if (duplicateTarget) {
      const existingRow =
        structure.perspectives[duplicateTarget.perspectiveIndex].objectives[
          duplicateTarget.objectiveIndex
        ].row;

      issues.add(
        objectivesName,
        row.rowNumber,
        STRUCTURE_COLUMNS.objectiveKey,
        key,
        `The key "${key}" is already used on row ${existingRow}. Every key must be unique within its sheet.`,
      );

      return;
    }

    const perspectiveIndex = perspectiveIndexByKey.get(parentKey.toLowerCase());

    if (perspectiveIndex === undefined) {
      issues.add(
        objectivesName,
        row.rowNumber,
        STRUCTURE_COLUMNS.objectiveParentKey,
        parentKey,
        `No perspective on the Perspectives sheet uses the key "${parentKey}".`,
      );

      return;
    }

    const names =
      objectiveNamesByPerspective.get(perspectiveIndex) ??
      new Map<string, number>();
    objectiveNamesByPerspective.set(perspectiveIndex, names);

    const normalized = normalizeName(name);
    const duplicateNameRow = names.get(normalized.toLowerCase());

    if (duplicateNameRow !== undefined) {
      issues.add(
        objectivesName,
        row.rowNumber,
        STRUCTURE_COLUMNS.objectiveName,
        normalized,
        `The perspective "${structure.perspectives[perspectiveIndex].name}" already contains an objective named "${normalized}" (row ${duplicateNameRow}).`,
      );

      return;
    }

    const perspective = structure.perspectives[perspectiveIndex];

    names.set(normalized.toLowerCase(), row.rowNumber);
    objectiveTargets.set(key.toLowerCase(), {
      perspectiveIndex,
      objectiveIndex: perspective.objectives.length,
    });
    perspective.objectives.push({
      name: normalized,
      weight,
      row: row.rowNumber,
      activities: [],
    });
  });

  /* --- Activities -------------------------------------------------------- */

  type ActivityTarget = ObjectiveTarget & { activityIndex: number };

  const activityTargets = new Map<string, ActivityTarget>();
  const activityNamesByObjective = new Map<string, Map<string, number>>();

  activitiesTable.eachRow((row) => {
    if (row.issues.length > 0) {
      issues.addAll(row.issues);
      return;
    }

    const before = issues.all.length;
    const key = readKey(
      row,
      STRUCTURE_COLUMNS.activityKey,
      activitiesName,
      issues,
    );
    const objectiveKey = readKey(
      row,
      STRUCTURE_COLUMNS.activityParentKey,
      activitiesName,
      issues,
    );
    const name = row.text(STRUCTURE_COLUMNS.activityName, {
      required: true,
      maxLength: 250,
    });
    const weight = readWeight(
      row,
      STRUCTURE_COLUMNS.activityWeight,
      activitiesName,
      issues,
    );
    const unitText = row.text(STRUCTURE_COLUMNS.activityUnit, {
      required: true,
      maxLength: 20,
    });
    const directionText = row.text(STRUCTURE_COLUMNS.activityDirection, {
      maxLength: 40,
    });
    const targetMetricText = row.text(STRUCTURE_COLUMNS.activityTargetMetricMode, { maxLength: 40 });
    const annualTarget = row.decimal(STRUCTURE_COLUMNS.activityTarget, {
      required: true,
    });
    const baseline = row.decimal(STRUCTURE_COLUMNS.activityBaseline);
    const responsibleText = row.text(
      STRUCTURE_COLUMNS.activityResponsibleUnits,
      { required: true, maxLength: 2000 },
    );
    const remark = row.text(STRUCTURE_COLUMNS.activityRemark, {
      maxLength: 2000,
    });

    issues.addAll(row.issues);

    if (
      !key ||
      !objectiveKey ||
      !name ||
      weight === null ||
      issues.all.length > before
    ) {
      return;
    }

    const duplicateTarget = activityTargets.get(key.toLowerCase());

    if (duplicateTarget) {
      const existingRow =
        structure.perspectives[duplicateTarget.perspectiveIndex].objectives[
          duplicateTarget.objectiveIndex
        ].activities[duplicateTarget.activityIndex].row;

      issues.add(
        activitiesName,
        row.rowNumber,
        STRUCTURE_COLUMNS.activityKey,
        key,
        `The key "${key}" is already used on row ${existingRow}. Every key must be unique within its sheet.`,
      );

      return;
    }

    const objectiveTarget = objectiveTargets.get(objectiveKey.toLowerCase());

    if (!objectiveTarget) {
      issues.add(
        activitiesName,
        row.rowNumber,
        STRUCTURE_COLUMNS.activityParentKey,
        objectiveKey,
        `No objective on the Objectives sheet uses the key "${objectiveKey}".`,
      );

      return;
    }

    const unit = (unitText ?? "").trim().toUpperCase();

    if (!isUnitOfMeasure(unit)) {
      issues.add(
        activitiesName,
        row.rowNumber,
        STRUCTURE_COLUMNS.activityUnit,
        unitText,
        `"${unitText}" is not a known unit of measure. Use one of: ${UNIT_OF_MEASURE_VALUES.join(
          ", ",
        )}.`,
      );

      return;
    }

    // Direction is optional: a template from before direction existed, or a
    // blank cell, keeps the long-standing higher-is-better behaviour.
    let direction: MeasurementDirection = DEFAULT_MEASUREMENT_DIRECTION;

    if (directionText !== null) {
      const parsed = parseMeasurementDirection(directionText);

      if (parsed === null) {
        issues.add(
          activitiesName,
          row.rowNumber,
          STRUCTURE_COLUMNS.activityDirection,
          directionText,
          `"${directionText}" is not a recognised direction. Write "Higher is better" or "Lower is better", or leave the cell blank.`,
        );

        return;
      }

      direction = parsed;
    }

    let targetMetricMode: TargetMetricMode;
    try { targetMetricMode = normalizeTargetMetricMode(targetMetricText); }
    catch { issues.add(activitiesName, row.rowNumber, STRUCTURE_COLUMNS.activityTargetMetricMode, targetMetricText, "Use PERIODIC, CUMULATIVE_YTD, or CUMULATIVE_DELTA. A blank cell means PERIODIC."); return; }

    if (annualTarget === null) {
      return;
    }

    if (baseline !== null && bscValueError(baseline, "Baseline")) {
      issues.add(
        activitiesName,
        row.rowNumber,
        STRUCTURE_COLUMNS.activityBaseline,
        String(baseline),
        "Baseline must be a number.",
      );

      return;
    }

    const responsibleUnits = [
      ...new Set(
        (responsibleText ?? "")
          .split(";")
          .map((entry) => normalizeName(entry))
          .filter(Boolean),
      ),
    ];

    if (responsibleUnits.length === 0) {
      issues.add(
        activitiesName,
        row.rowNumber,
        STRUCTURE_COLUMNS.activityResponsibleUnits,
        responsibleText,
        "Name at least one responsible department. Separate several with a semicolon.",
      );

      return;
    }

    const names =
      activityNamesByObjective.get(objectiveKey.toLowerCase()) ??
      new Map<string, number>();
    activityNamesByObjective.set(objectiveKey.toLowerCase(), names);

    const normalized = normalizeName(name);
    const duplicateNameRow = names.get(normalized.toLowerCase());

    if (duplicateNameRow !== undefined) {
      issues.add(
        activitiesName,
        row.rowNumber,
        STRUCTURE_COLUMNS.activityName,
        normalized,
        `The objective "${structure.perspectives[objectiveTarget.perspectiveIndex].objectives[objectiveTarget.objectiveIndex].name}" already contains an activity named "${normalized}" (row ${duplicateNameRow}).`,
      );

      return;
    }

    const objective =
      structure.perspectives[objectiveTarget.perspectiveIndex].objectives[
        objectiveTarget.objectiveIndex
      ];

    names.set(normalized.toLowerCase(), row.rowNumber);
    activityTargets.set(key.toLowerCase(), {
      ...objectiveTarget,
      activityIndex: objective.activities.length,
    });
    objective.activities.push({
      name: normalized,
      weight,
      unitOfMeasure: unit,
      direction,
      targetMetricMode,
      annualTarget,
      baseline: baseline ?? "0",
      remark: remark ? remark.trim() : null,
      responsibleUnits,
      responsibleDepartmentIds: [],
      responsibleUnitLabels: [],
      row: row.rowNumber,
    });
  });

  /* --- Weight totals ----------------------------------------------------- */

  checkGroupTotal(
    issues,
    perspectivesName,
    "perspectives",
    structure.perspectives.reduce(
      (total, perspective) => total + perspective.weight,
      0,
    ),
    structure.perspectives.map((perspective) => perspective.row),
    validateAfterImport,
  );

  structure.perspectives.forEach((perspective) => {
    checkGroupTotal(
      issues,
      objectivesName,
      `objectives under "${perspective.name}"`,
      perspective.objectives.reduce(
        (total, objective) => total + objective.weight,
        0,
      ),
      perspective.objectives.map((objective) => objective.row),
      validateAfterImport,
    );

    perspective.objectives.forEach((objective) => {
      checkGroupTotal(
        issues,
        activitiesName,
        `activities under "${objective.name}"`,
        objective.activities.reduce(
          (total, activity) => total + activity.weight,
          0,
        ),
        objective.activities.map((activity) => activity.row),
        validateAfterImport,
      );
    });
  });

  /* --- Shape ------------------------------------------------------------- */

  if (structure.perspectives.length === 0) {
    issues.add(
      perspectivesName,
      null,
      null,
      null,
      "The Perspectives sheet has no rows. Fill in at least one perspective.",
    );

    return null;
  }

  if (validateAfterImport) {
    structure.perspectives.forEach((perspective) => {
      if (perspective.objectives.length === 0) {
        issues.add(
          objectivesName,
          null,
          null,
          perspective.name,
          `Perspective "${perspective.name}" has no objectives. Add at least one before validating.`,
        );
      }

      perspective.objectives.forEach((objective) => {
        if (objective.activities.length === 0) {
          issues.add(
            activitiesName,
            null,
            null,
            objective.name,
            `Objective "${objective.name}" has no activities. Add at least one before validating.`,
          );
        }
      });
    });
  }

  return issues.hasErrors ? null : structure;
}

/**
 * Fold a department name to a comparison key so small spelling differences do
 * not block an import: case, accents, punctuation, ampersand-versus-"and" and
 * spacing all disappear. Letters and digits are kept in order, so genuinely
 * different names still differ.
 */
function departmentMatchKey(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "");
}

const DEPARTMENT_SUFFIX = /(?:department|dept|directorate|division|unit|section)$/;

/**
 * The comparison keys for a department name. The second key additionally drops
 * a trailing organisational word ("Finance Department" also matches "Finance"),
 * because that is one of the most common ways a name is written differently.
 */
function departmentMatchKeys(value: string): string[] {
  const primary = departmentMatchKey(value);

  if (!primary) {
    return [];
  }

  const withoutSuffix = primary.replace(DEPARTMENT_SUFFIX, "");

  return withoutSuffix && withoutSuffix !== primary
    ? [primary, withoutSuffix]
    : [primary];
}

/**
 * Turns the department names written on the Activities sheet into department
 * IDs. Matching tolerates the spelling variation people actually type —
 * capitalisation, accents, punctuation, "&"/"and", extra spacing and a trailing
 * "Department"/"Unit" — while an unknown or ambiguous name is still a row-level
 * error rather than a silent omission or a guess.
 */
async function resolveResponsibleDepartments(
  structure: ParsedStructure,
  notes: string[],
): Promise<void> {
  const departments = await prisma.department.findMany({
    where: { isActive: true },
    select: { id: true, name: true },
  });

  const exactByName = new Map(
    departments.map((department) => [
      department.name.trim().toLowerCase(),
      department,
    ]),
  );

  const byFoldedKey = new Map<string, typeof departments>();

  for (const department of departments) {
    for (const key of departmentMatchKeys(department.name)) {
      const bucket = byFoldedKey.get(key) ?? [];

      if (!bucket.some((entry) => entry.id === department.id)) {
        bucket.push(department);
      }

      byFoldedKey.set(key, bucket);
    }
  }

  for (const perspective of structure.perspectives) {
    for (const objective of perspective.objectives) {
      for (const activity of objective.activities) {
        const resolved: string[] = [];
        const labels: string[] = [];

        for (const name of activity.responsibleUnits) {
          const exact = exactByName.get(name.trim().toLowerCase());

          if (exact) {
            resolved.push(exact.id);
            continue;
          }

          const candidates = departmentMatchKeys(name)
            .map((key) => byFoldedKey.get(key) ?? [])
            .find((bucket) => bucket.length > 0);

          if (!candidates || candidates.length === 0) {
            labels.push(name);
            notes.push(`Warning: Activities row ${activity.row}: "${name}" was saved as a responsible-unit label because it does not match an active department.`);

            continue;
          }

          if (candidates.length > 1) {
            labels.push(name);
            notes.push(`Warning: Activities row ${activity.row}: "${name}" matches multiple departments; it will be preserved as written.`);
            continue;
          }

          resolved.push(candidates[0]!.id);
        }

        activity.responsibleDepartmentIds = [...new Set(resolved)];
        activity.responsibleUnitLabels = [...new Set(labels)];
      }
    }
  }
}

/* -------------------------------------------------------------------------- */
/* MONTHLY PLANS AND ACTUALS                                                  */
/* -------------------------------------------------------------------------- */

type MonthColumn = { header: string; monthIndex: number };

function locateMonthColumns(
  table: SheetTable,
  fiscalYear: number,
  issues: IssueCollector,
): MonthColumn[] {
  const columns: MonthColumn[] = [];
  const seen = new Set<number>();

  for (const header of table.headerTexts()) {
    const parsed = parseMonthColumnHeader(header);

    if (!parsed) {
      continue;
    }

    if (parsed.fiscalYear !== null && parsed.fiscalYear !== fiscalYear) {
      issues.add(
        table.name,
        1,
        header,
        null,
        `This month column belongs to ${formatFiscalYearLabel(
          parsed.fiscalYear,
        )}, but the selected scorecard is ${formatFiscalYearLabel(
          fiscalYear,
        )}. Download the template for the correct fiscal year.`,
      );

      continue;
    }

    if (seen.has(parsed.monthIndex)) {
      continue;
    }

    seen.add(parsed.monthIndex);
    columns.push({ header, monthIndex: parsed.monthIndex });
  }

  return columns;
}

type MonthlyRows = {
  values: MonthlyValueInput[];
  created: number;
  updated: number;
  unchanged: number;
  /** Actuals left untouched because a value was already recorded. */
  skipped: number;
  /** Human-readable description of each skipped actual, for the preview. */
  skippedDetails: ImportConflict[];
  conflicts: ImportConflict[];
  rowsRead: number;
};

function readMonthlyRows(
  table: SheetTable,
  monthColumns: MonthColumn[],
  activityById: Map<string, { name: string; unitOfMeasure: UnitOfMeasure }>,
  existing: Map<string, string>,
  kind: "plans" | "actuals",
  issues: IssueCollector,
): MonthlyRows {
  const result: MonthlyRows = {
    values: [],
    created: 0,
    updated: 0,
    unchanged: 0,
    skipped: 0,
    skippedDetails: [],
    conflicts: [],
    rowsRead: 0,
  };

  const seen = new Map<string, { value: string; row: number }>();
  let nameMismatches = 0;

  table.eachRow((row) => {
    result.rowsRead += 1;

    if (row.issues.length > 0) {
      issues.addAll(row.issues);
      return;
    }

    const before = issues.all.length;
    const activityId = row.text(MONTHLY_COLUMNS.activityId, {
      required: true,
      maxLength: 64,
    });

    issues.addAll(row.issues);

    if (!activityId || issues.all.length > before) {
      return;
    }

    const activity = activityById.get(activityId);

    if (!activity) {
      issues.add(
        table.name,
        row.rowNumber,
        MONTHLY_COLUMNS.activityId,
        activityId,
        "This row does not belong to the selected scorecard. Download a fresh template for that scorecard and copy your values into it.",
      );

      return;
    }

    const writtenName = row.text(MONTHLY_COLUMNS.activityName);

    if (
      writtenName &&
      writtenName.trim().toLowerCase() !== activity.name.trim().toLowerCase()
    ) {
      nameMismatches += 1;
    }

    for (const column of monthColumns) {
      const monthIssuesBefore = issues.all.length;
      const value = row.decimal(column.header);

      issues.addAll(row.issues);

      if (issues.all.length > monthIssuesBefore) {
        continue;
      }

      if (value === null) {
        continue;
      }

      if (bscValueError(value)) {
        issues.add(
          table.name,
          row.rowNumber,
          column.header,
          String(value),
          "Monthly values must be non-negative numbers.",
        );

        continue;
      }

      const key = `${activityId}:${column.monthIndex}`;
      const previous = seen.get(key);

      if (previous && !toDecimal(previous.value).eq(value)) {
        issues.add(
          table.name,
          row.rowNumber,
          column.header,
          String(value),
          `${describeMonth(column.monthIndex)} for this activity already has the value ${previous.value} on row ${previous.row}. A month may only appear once per activity.`,
        );

        continue;
      }

      if (previous) {
        continue;
      }

      seen.set(key, { value, row: row.rowNumber });

      const stored = existing.get(key);

      if (stored === undefined) {
        result.values.push({
          activityId,
          monthIndex: column.monthIndex,
          value,
        });
        result.created += 1;
        continue;
      }

      if (kind === "actuals") {
        // A recorded actual is never replaced by an import, whether the
        // workbook agrees with it or not. The field is reported as skipped so
        // the administrator can see exactly what was left alone.
        result.skipped += 1;
        result.skippedDetails.push({
          sheet: table.name,
          row: row.rowNumber,
          description: `${activity.name} · ${describeMonth(
            column.monthIndex,
          )}: already recorded as ${stored}; the workbook value ${value} was not applied.`,
        });
        continue;
      }

      if (toDecimal(stored).eq(value)) {
        result.unchanged += 1;
        continue;
      }

      result.conflicts.push({
        sheet: table.name,
        row: row.rowNumber,
        description: `${activity.name} · ${describeMonth(
          column.monthIndex,
        )}: stored plan ${stored}, workbook ${value}.`,
      });

      result.values.push({ activityId, monthIndex: column.monthIndex, value });
      result.updated += 1;
    }
  });

  if (nameMismatches > 0) {
    issues.add(
      table.name,
      null,
      MONTHLY_COLUMNS.activityName,
      null,
      `${nameMismatches} row${
        nameMismatches === 1 ? "" : "s"
      } name an activity differently from the selected scorecard. Rows are matched on the Activity ID column only, so this is a warning rather than an error.`,
    );
  }

  return result;
}

/* -------------------------------------------------------------------------- */
/* ANALYSIS                                                                   */
/* -------------------------------------------------------------------------- */

export type ImportRequest = {
  kind: ImportKind;
  file: { name: string; bytes: ArrayBuffer };
  departmentId: string;
  fiscalYear: number;
  scorecardId: string;
  overwrite: boolean;
  validateAfterImport: boolean;
};

function trimIssues(issues: ImportIssue[], notes: string[]): ImportIssue[] {
  if (issues.length <= MAX_REPORTED_ISSUES) {
    return issues;
  }

  notes.push(
    `${issues.length - MAX_REPORTED_ISSUES} further problems are not listed. Fix the ones shown and import the file again.`,
  );

  return issues.slice(0, MAX_REPORTED_ISSUES);
}

async function analyseStructure(
  actor: ScorecardActor,
  scope: DepartmentScope,
  request: ImportRequest,
): Promise<Analysis> {
  const issues = new IssueCollector();

  if (!request.departmentId) {
    throw new ScorecardServiceError(
      "Select the department this scorecard belongs to.",
      "VALIDATION_ERROR",
    );
  }

  assertCanViewDepartment(scope, request.departmentId);

  const year = request.fiscalYear;

  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw new ScorecardServiceError(
      "Select a fiscal year between 2000 and 2100.",
      "VALIDATION_ERROR",
    );
  }

  const department = await prisma.department.findUnique({
    where: { id: request.departmentId },
    select: { id: true, name: true, isActive: true },
  });

  if (!department) {
    throw new ScorecardServiceError("Department not found.", "NOT_FOUND");
  }

  const existing = await prisma.scorecard.findUnique({
    where: {
      departmentId_year: { departmentId: department.id, year },
    },
    select: { id: true, validatedAt: true, status: true },
  });

  const monthlyDataCount = existing
    ? await prisma.monthlyPlan.count({ where: { scorecardId: existing.id } }) +
      (await prisma.monthlyActual.count({ where: { scorecardId: existing.id } }))
    : 0;

  const mode: "create" | "replace" = existing ? "replace" : "create";
  if (existing) assertCanEditDepartment(scope, department.id);
  else assertCanCreateDepartmentScorecard(scope, department.id);

  if (
    existing &&
    (existing.status === "SUBMITTED" || existing.status === "APPROVED")
  ) {
    issues.add(
      "Workbook",
      null,
      null,
      null,
      existing.status === "SUBMITTED"
        ? "This scorecard's structure is awaiting review, so it cannot be replaced by an import. Wait for the reviewer's decision first."
        : "This scorecard's structure has been approved and is locked. A company-wide administrator must reopen it before an import can replace it.",
    );
  }

  if (existing && monthlyDataCount > 0) {
    issues.add(
      "Workbook",
      null,
      null,
      null,
      "This scorecard already has monthly plans or actuals recorded. Its structure cannot be replaced by an import, because that would destroy activities that have monthly data linked to them. Change it with the scorecard editor instead, or import into a fiscal year that has no monthly data yet.",
    );
  }

  if (!department.isActive && !issues.hasErrors) {
    issues.add(
      "Workbook",
      null,
      null,
      null,
      `"${department.name}" is inactive. Reactivate the department before importing a scorecard structure for it.`,
    );
  }

  const notes: string[] = [];
  let structure: ParsedStructure | null = null;

  if (!issues.hasErrors) {
    const upload = await openUpload(
      request.file,
      { departmentName: department.name, fiscalYear: year },
      issues,
    );

    if (upload) {
      notes.push(...upload.notes);
      structure = parseStructureWorkbook(
        upload.workbook,
        request.validateAfterImport,
        issues,
      );

      if (structure) {
        await resolveResponsibleDepartments(structure, notes);
      }
    }
  }

  const activityCount =
    structure?.perspectives.reduce(
      (total, perspective) =>
        total +
        perspective.objectives.reduce(
          (objectiveTotal, objective) =>
            objectiveTotal + objective.activities.length,
          0,
        ),
      0,
    ) ?? 0;

  if (structure && !issues.hasErrors) {
    notes.push(
      `This import will ${
        mode === "create"
          ? "create a new scorecard"
          : "replace the whole existing structure of the draft scorecard"
      } with ${structure.perspectives.length} perspective${
        structure.perspectives.length === 1 ? "" : "s"
      } and ${activityCount} activit${activityCount === 1 ? "y" : "ies"}.`,
    );

    if (mode === "replace") {
      notes.push(
        existing?.validatedAt
          ? "The existing scorecard is validated. Importing clears that validation, so it becomes an editable draft again and must be re-validated."
          : "The existing scorecard is an unvalidated draft. Its structure is replaced entirely; nothing that is not in the workbook survives.",
      );
    }
  }

  const preview: ImportPreview = {
    kind: "structure",
    target: {
      scorecardId: existing?.id ?? null,
      departmentId: department.id,
      departmentName: department.name,
      fiscalYear: year,
      mode,
    },
    sheetRows: activityCount,
    created: activityCount,
    updated: 0,
    unchanged: 0,
    skipped: 0,
    conflicts: [],
    issues: trimIssues(issues.all, notes),
    canCommit: structure !== null && !issues.hasErrors,
    // Replacing an existing structure is destructive, so it always needs an
    // explicit confirmation even when the draft is empty.
    requiresOverwrite: mode === "replace",
    notes,
  };

  if (!structure || issues.hasErrors) {
    return { preview, plan: null };
  }

  return {
    preview,
    plan: {
      kind: "structure",
      mode,
      scorecardId: existing?.id ?? null,
      departmentId: department.id,
      departmentName: department.name,
      fiscalYear: year,
      structure,
      validateAfterImport: request.validateAfterImport,
    },
  };
}

async function loadWritableScorecard(
  scope: DepartmentScope,
  scorecardId: string,
): Promise<LoadedScorecard> {
  const writable = await loadScorecardsForEvaluation({
    id: scorecardId,
    departmentId: { in: scope.writableDepartmentIds },
  });

  if (writable[0]) {
    return writable[0];
  }

  const viewable = await loadScorecardsForEvaluation({
    id: scorecardId,
    departmentId: { in: scope.viewableDepartmentIds },
  });

  if (viewable[0]) {
    throw new ScorecardServiceError(
      "This scorecard belongs to a subordinate department. Only that department's own administrators can import data into it.",
      "FORBIDDEN",
    );
  }

  throw new ScorecardServiceError(
    "Scorecard not found. Choose a scorecard from your own department.",
    "NOT_FOUND",
  );
}

async function analysisForMonthly(
  actor: ScorecardActor,
  scope: DepartmentScope,
  request: ImportRequest,
): Promise<Analysis> {
  const issues = new IssueCollector();

  if (!request.scorecardId) {
    throw new ScorecardServiceError(
      "Select the scorecard to import into.",
      "VALIDATION_ERROR",
    );
  }

  const scorecard = await loadWritableScorecard(scope, request.scorecardId);
  const evaluated = evaluateScorecard(scorecard, ALL_FISCAL_MONTH_INDEXES);
  const kind = request.kind === "plans" ? "plans" : "actuals";

  const activityById = new Map<
    string,
    { name: string; unitOfMeasure: UnitOfMeasure }
  >();

  for (const perspective of evaluated.perspectives) {
    for (const objective of perspective.objectives) {
      for (const activity of objective.activities) {
        activityById.set(activity.id, {
          name: activity.name,
          unitOfMeasure: activity.unitOfMeasure,
        });
      }
    }
  }

  const existing = await loadExistingMonthlyValues(
    scorecard.id,
    scorecard.year,
    kind,
  );

  const notes: string[] = [];
  let rows: MonthlyRows | null = null;

  if (
    kind === "plans" &&
    (scorecard.planStatus === "SUBMITTED" || scorecard.planStatus === "APPROVED")
  ) {
    issues.add(
      "Workbook",
      null,
      null,
      null,
      scorecard.planStatus === "SUBMITTED"
        ? "These monthly plans are awaiting review and are locked. An import cannot change them until the reviewer decides."
        : "These monthly plans have been approved and are locked. A company-wide administrator must reopen them before an import can change them.",
    );
  } else if (evaluated.activityCount === 0) {
    issues.add(
      "Workbook",
      null,
      null,
      null,
      "This scorecard has no activities yet, so there is nothing to import against. Build and validate its structure first.",
    );
  } else {
    const upload = await openUpload(
      request.file,
      { departmentName: scorecard.department.name, fiscalYear: scorecard.year },
      issues,
    );

    if (upload) {
      notes.push(...upload.notes);

      const sheetName =
        kind === "plans" ? TEMPLATE_SHEETS.plans : TEMPLATE_SHEETS.actuals;

      try {
        const table = SheetTable.from(upload.workbook, sheetName);

        table.requireHeaders([MONTHLY_COLUMNS.activityId]);

        const monthColumns = locateMonthColumns(
          table,
          scorecard.year,
          issues,
        );

        if (monthColumns.length === 0 && !issues.hasErrors) {
          issues.add(
            sheetName,
            null,
            null,
            null,
            `No month columns were found on the "${sheetName}" sheet. Download a fresh template — its headers name the fiscal month, for example "FY${scorecard.year}-M1 · July".`,
          );
        }

        if (!issues.hasErrors) {
          rows = readMonthlyRows(
            table,
            monthColumns,
            activityById,
            existing,
            kind,
            issues,
          );
        }
      } catch (error) {
        if (error instanceof ImportFormatError) {
          issues.add("Workbook", null, null, null, error.message);
        } else {
          throw error;
        }
      }
    }
  }

  if (!evaluated.isValidated) {
    notes.push(
      "This scorecard's structure is still a draft. Values can be imported, but no consolidated score is produced until it is validated.",
    );
  }

  if (rows) {
    notes.push(
      `${rows.rowsRead} row${rows.rowsRead === 1 ? "" : "s"} read: ${
        rows.created
      } new value${rows.created === 1 ? "" : "s"}, ${
        rows.updated
      } change${rows.updated === 1 ? "" : "s"}, ${
        rows.unchanged
      } already matching${
        rows.skipped > 0
          ? `, ${rows.skipped} recorded actual${
              rows.skipped === 1 ? "" : "s"
            } left untouched`
          : ""
      }.`,
    );

    if (rows.skipped > 0) {
      const examples = rows.skippedDetails
        .slice(0, 8)
        .map((detail) => detail.description);

      notes.push(
        `${rows.skipped} month${
          rows.skipped === 1 ? " already has" : "s already have"
        } a recorded actual. ${
          rows.skipped === 1 ? "That field is" : "Those fields are"
        } skipped, not overwritten — imported actuals only fill empty months. Only a company-wide administrator can correct a recorded actual in the data-entry screen, where the change is audited.`,
      );
      notes.push(...examples);

      if (rows.skippedDetails.length > examples.length) {
        notes.push(
          `${rows.skippedDetails.length - examples.length} further skipped field${
            rows.skippedDetails.length - examples.length === 1 ? " is" : "s are"
          } not listed.`,
        );
      }
    }

    if (rows.conflicts.length > 0) {
      notes.push(
        `${rows.conflicts.length} month${
          rows.conflicts.length === 1 ? "" : "s"
        } already ${rows.conflicts.length === 1 ? "has" : "have"} a different stored plan. Importing replaces ${
          rows.conflicts.length === 1 ? "it" : "them"
        } and must be confirmed.`,
      );
    }
  }

  const preview: ImportPreview = {
    kind,
    target: {
      scorecardId: scorecard.id,
      departmentId: scorecard.departmentId,
      departmentName: scorecard.department.name,
      fiscalYear: scorecard.year,
      mode: "update",
    },
    sheetRows: rows?.rowsRead ?? 0,
    created: rows?.created ?? 0,
    updated: rows?.updated ?? 0,
    unchanged: rows?.unchanged ?? 0,
    skipped: rows?.skipped ?? 0,
    conflicts: rows?.conflicts ?? [],
    issues: trimIssues(issues.all, notes),
    canCommit: rows !== null && !issues.hasErrors,
    requiresOverwrite: (rows?.conflicts.length ?? 0) > 0,
    notes,
  };

  if (!rows || issues.hasErrors) {
    return { preview, plan: null };
  }

  return {
    preview,
    plan: {
      kind,
      scorecardId: scorecard.id,
      departmentId: scorecard.departmentId,
      departmentName: scorecard.department.name,
      fiscalYear: scorecard.year,
      values: rows.values,
      created: rows.created,
      updated: rows.updated,
      unchanged: rows.unchanged,
      skipped: rows.skipped,
      skippedDetails: rows.skippedDetails,
      conflicts: rows.conflicts,
    },
  };
}

async function loadExistingMonthlyValues(
  scorecardId: string,
  fiscalYear: number,
  kind: "plans" | "actuals",
): Promise<Map<string, string>> {
  const map = new Map<string, string>();

  if (kind === "plans") {
    const plans = await prisma.monthlyPlan.findMany({
      where: { scorecardId, year: fiscalYear },
      select: { activityId: true, monthIndex: true, plannedValue: true },
    });

    for (const plan of plans) {
      map.set(
        `${plan.activityId}:${plan.monthIndex}`,
        plan.plannedValue.toString(),
      );
    }

    return map;
  }

  const actuals = await prisma.monthlyActual.findMany({
    where: { scorecardId, OR: [{ year: fiscalYear, month: { gte: 7, lte: 12 } }, { year: fiscalYear + 1, month: { gte: 1, lte: 6 } }] },
    select: { activityId: true, month: true, actualValue: true },
  });

  const calendarMonthToIndex = new Map<number, FiscalMonthIndex>(
    FISCAL_MONTHS.map((month): [number, FiscalMonthIndex] => [
      month.calendarMonth,
      month.index,
    ]),
  );

  for (const actual of actuals) {
    const monthIndex = calendarMonthToIndex.get(actual.month);

    if (monthIndex === undefined) {
      continue;
    }

    map.set(`${actual.activityId}:${monthIndex}`, actual.actualValue.toString());
  }

  return map;
}

async function analyse(
  actor: ScorecardActor,
  request: ImportRequest,
): Promise<Analysis> {
  const scope = await requireImportScope(actor);

  if (request.kind === "structure") {
    return analyseStructure(actor, scope, request);
  }

  return analysisForMonthly(actor, scope, request);
}

/* -------------------------------------------------------------------------- */
/* PUBLIC API                                                                 */
/* -------------------------------------------------------------------------- */

export async function previewImport(
  actor: ScorecardActor,
  request: ImportRequest,
): Promise<ImportPreview> {
  return (await analyse(actor, request)).preview;
}

export async function commitImport(
  actor: ScorecardActor,
  request: ImportRequest,
): Promise<ImportOutcome> {
  const { preview, plan } = await analyse(actor, request);

  if (!plan || !preview.canCommit) {
    const firstIssue = preview.issues[0];

    throw new ScorecardServiceError(
      firstIssue
        ? `The workbook cannot be imported: ${firstIssue.reason}`
        : "The workbook cannot be imported. Correct the reported problems and try again.",
      "VALIDATION_ERROR",
    );
  }

  // The confirmation is enforced here, not in the page, so a hand-crafted
  // request cannot skip it.
  if (preview.requiresOverwrite && !request.overwrite) {
    throw new ScorecardServiceError(
      plan.kind === "structure"
        ? "Replacing an existing scorecard structure overwrites it completely. Confirm the replacement to continue."
        : `${plan.conflicts.length} stored plan${
            plan.conflicts.length === 1 ? "" : "s"
          } would be replaced. Confirm the overwrite to continue.`,
      "CONFLICT",
    );
  }

  if (plan.kind === "structure") {
    return commitStructure(actor, plan);
  }

  return commitMonthly(actor, plan);
}

async function commitStructure(
  actor: ScorecardActor,
  plan: StructurePlan,
): Promise<ImportOutcome> {
  const nested = {
    create: plan.structure.perspectives.map((perspective, perspectiveIndex) => ({
      name: perspective.name,
      weight: perspective.weight,
      sortOrder: perspectiveIndex,
      objectives: {
        create: perspective.objectives.map((objective, objectiveIndex) => ({
          name: objective.name,
          weight: objective.weight,
          sortOrder: objectiveIndex,
          activities: {
            create: objective.activities.map((activity, activityIndex) => ({
              name: activity.name,
              weight: activity.weight,
              unitOfMeasure: activity.unitOfMeasure,
              direction: activity.direction,
              targetMetricMode: activity.targetMetricMode,
              annualTarget: activity.annualTarget,
              baseline: activity.baseline,
              remark: activity.remark,
              responsibleUnitLabels: activity.responsibleUnitLabels,
              sortOrder: activityIndex,
              responsibleUnits: {
                create: activity.responsibleDepartmentIds.map((departmentId) => ({
                  departmentId,
                })),
              },
            })),
          },
        })),
      },
    })),
  };

  const scorecardId = await prisma.$transaction(async (tx) => {
    const scope = await resolveDepartmentScope(actor);
    if (plan.mode === "create") assertCanCreateDepartmentScorecard(scope, plan.departmentId);
    else assertCanEditDepartment(scope, plan.departmentId);
    if (plan.scorecardId) await lockScorecard(tx, plan.scorecardId);
    if (plan.mode === "replace" && plan.scorecardId) {
      // Re-checked inside the transaction: an import must never destroy a
      // structure that was submitted or approved for review, nor activities
      // that gained monthly data between preview and commit.
      const current = await tx.scorecard.findUnique({
        where: { id: plan.scorecardId },
        select: { status: true },
      });

      if (!current) {
        throw new ScorecardServiceError(
          "This scorecard was deleted while you were importing. Reload the page.",
          "NOT_FOUND",
        );
      }

      if (current.status === "SUBMITTED" || current.status === "APPROVED") {
        throw new ScorecardServiceError(
          "This scorecard was submitted for review while you were importing, so its structure is now locked. Reload the page and review the scorecard instead.",
          "CONFLICT",
        );
      }

      const [planCount, actualCount] = await Promise.all([
        tx.monthlyPlan.count({ where: { scorecardId: plan.scorecardId } }),
        tx.monthlyActual.count({ where: { scorecardId: plan.scorecardId } }),
      ]);

      if (planCount > 0 || actualCount > 0) {
        throw new ScorecardServiceError(
          "Monthly plans or actuals were recorded for this scorecard while you were importing. Its structure can no longer be replaced. Reload the page and review the scorecard editor instead.",
          "CONFLICT",
        );
      }

      await tx.perspective.deleteMany({
        where: { scorecardId: plan.scorecardId },
      });

      await tx.scorecard.update({
        where: { id: plan.scorecardId },
        data: {
          validatedAt: null,
          validatedByUserId: null,
          perspectives: nested,
        },
      });

      return plan.scorecardId;
    }

    const created = await tx.scorecard.create({
      data: {
        departmentId: plan.departmentId,
        year: plan.fiscalYear,
        perspectives: nested,
      },
      select: { id: true },
    });

    return created.id;
  });

  let validated = false;
  const activities = countActivities(plan.structure);

  const target: ImportTarget = {
    scorecardId,
    departmentId: plan.departmentId,
    departmentName: plan.departmentName,
    fiscalYear: plan.fiscalYear,
    mode: plan.mode,
  };

  if (plan.validateAfterImport) {
    try {
      await validateScorecardWeights(actor, scorecardId);
      validated = true;
    } catch (error) {
      if (!(error instanceof ScorecardServiceError)) {
        throw error;
      }

      return {
        kind: "structure",
        target,
        created: activities,
        updated: 0,
        unchanged: 0,
        skipped: 0,
        validated: false,
        message: `The structure was imported, but validation failed: ${error.message} The scorecard remains an unvalidated draft, so you can keep editing it.`,
      };
    }
  }

  return {
    kind: "structure",
    target,
    created: activities,
    updated: 0,
    unchanged: 0,
    skipped: 0,
    validated,
    message:
      plan.mode === "create"
        ? `Imported a new scorecard structure: ${plan.structure.perspectives.length} perspectives and ${activities} activities.${
            validated ? " The scorecard was validated." : ""
          } It remains a draft and must be submitted for review when you are ready.`
        : `Replaced the scorecard structure: ${plan.structure.perspectives.length} perspectives and ${activities} activities.${
            validated
              ? " The scorecard was validated."
              : " It is an unvalidated draft and must be re-validated."
          }`,
  };
}

function countActivities(structure: ParsedStructure): number {
  return structure.perspectives.reduce(
    (total, perspective) =>
      total +
      perspective.objectives.reduce(
        (objectiveTotal, objective) =>
          objectiveTotal + objective.activities.length,
        0,
      ),
    0,
  );
}

async function commitMonthly(
  actor: ScorecardActor,
  plan: MonthlyPlan,
): Promise<ImportOutcome> {
  const target: ImportTarget = {
    scorecardId: plan.scorecardId,
    departmentId: plan.departmentId,
    departmentName: plan.departmentName,
    fiscalYear: plan.fiscalYear,
    mode: "update",
  };

  if (plan.values.length === 0) {
    return {
      kind: plan.kind,
      target,
      created: 0,
      updated: 0,
      unchanged: plan.unchanged,
      skipped: plan.skipped,
      validated: false,
      message:
        plan.skipped > 0
          ? `Nothing to import: all ${plan.skipped} month${
              plan.skipped === 1 ? " already has" : "s already have"
            } a recorded actual and ${
              plan.skipped === 1 ? "was" : "were"
            } left untouched.${
              plan.unchanged > 0
                ? ` ${plan.unchanged} value${
                    plan.unchanged === 1 ? "" : "s"
                  } already matched.`
                : ""
            }`
          : `Nothing to import: every value in the workbook already matches what is stored (${plan.unchanged} value${
              plan.unchanged === 1 ? "" : "s"
            } checked).`,
    };
  }

  // Delegated so the import inherits the same scope checks, one-time actual
  // locking, review locks and transaction semantics as the on-screen editors.
  // Actuals are imported in SKIP mode: a month that already has a recorded
  // value is never replaced, even by an administrator.
  let skipped = plan.skipped;
  // The actuals count is taken from the write itself rather than the preview:
  // a value recorded between preview and commit is skipped, and the report
  // must say how many rows were really written.
  let created = plan.created;

  if (plan.kind === "plans") {
    await saveMonthlyPlans(actor, plan.scorecardId, plan.values);
  } else {
    const result = await saveMonthlyActuals(
      actor,
      plan.scorecardId,
      plan.values,
      { onExisting: "SKIP" },
    );

    skipped += result.skipped.length;
    created = result.saved;
  }

  return {
    kind: plan.kind,
    target,
    created,
    updated: plan.updated,
    unchanged: plan.unchanged,
    skipped,
    validated: false,
    message:
      plan.kind === "plans"
        ? `Imported ${plan.created} new monthly plan value${
            plan.created === 1 ? "" : "s"
          }${
            plan.updated > 0
              ? ` and replaced ${plan.updated} existing plan value${
                  plan.updated === 1 ? "" : "s"
                }`
              : ""
          }. These plans remain a draft; preview the calculations and submit them separately for approval.`
        : `Imported ${created} monthly actual value${
            created === 1 ? "" : "s"
          }${
            skipped > 0
              ? `, skipped ${skipped} month${
                  skipped === 1 ? " that already had" : "s that already had"
                } a recorded value`
              : ""
          }. The imported fields are now locked.`,
  };
}

/* -------------------------------------------------------------------------- */
/* OPTIONS AND TEMPLATES                                                      */
/* -------------------------------------------------------------------------- */

function toScorecardOption(
  scorecard: {
    id: string;
    departmentId: string;
    year: number;
    validatedAt: Date | null;
    department: { name: string };
  },
  hasMonthlyData: boolean,
): ImportScorecardOption {
  return {
    id: scorecard.id,
    departmentId: scorecard.departmentId,
    departmentName: scorecard.department.name,
    year: scorecard.year,
    validated: scorecard.validatedAt !== null,
    hasMonthlyData,
    label: `${scorecard.department.name} — ${formatFiscalYearLabel(scorecard.year)}`,
  };
}

export async function getImportOptions(
  actor: ScorecardActor,
): Promise<ImportOptionsDto> {
  const currentFiscalYear = getCurrentFiscalYear();

  const scope = await resolveDepartmentScope(actor);

  const [departments, scorecards] = await Promise.all([
    prisma.department.findMany({
      where: {
        id: { in: [...new Set([...scope.writableDepartmentIds, ...scope.creatableDepartmentIds])] },
        isActive: true,
      },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.scorecard.findMany({
      where: { departmentId: { in: scope.writableDepartmentIds } },
      select: {
        id: true,
        departmentId: true,
        year: true,
        validatedAt: true,
        department: { select: { name: true } },
      },
      orderBy: [{ year: "desc" }, { department: { name: "asc" } }],
    }),
  ]);

  const scorecardIds = scorecards.map((scorecard) => scorecard.id);
  const scorecardsWithMonthlyData = new Set<string>();

  if (scorecardIds.length > 0) {
    const [planGroups, actualGroups] = await Promise.all([
      prisma.monthlyPlan.groupBy({
        by: ["scorecardId"],
        where: { scorecardId: { in: scorecardIds } },
        _count: { _all: true },
      }),
      prisma.monthlyActual.groupBy({
        by: ["scorecardId"],
        where: { scorecardId: { in: scorecardIds } },
        _count: { _all: true },
      }),
    ]);

    for (const group of [...planGroups, ...actualGroups]) {
      scorecardsWithMonthlyData.add(group.scorecardId);
    }
  }

  const fiscalYears = new Set<number>([currentFiscalYear]);

  scorecards.forEach((scorecard) => fiscalYears.add(scorecard.year));

  if (currentFiscalYear + 1 <= 2100) {
    fiscalYears.add(currentFiscalYear + 1);
  }

  return {
    canImport: true,
    restriction: "Import into departments where you have the required create or edit rights. Grants apply to individual departments.",
    departments,
    scorecards: scorecards.map((scorecard) =>
      toScorecardOption(
        scorecard,
        scorecardsWithMonthlyData.has(scorecard.id),
      ),
    ),
    fiscalYears: [...fiscalYears].sort((a, b) => b - a),
    currentFiscalYear,
  };
}

export type TemplateRequest = {
  kind: ImportKind;
  departmentId: string;
  fiscalYear: number;
  scorecardId: string;
};

export async function buildTemplate(
  actor: ScorecardActor,
  request: TemplateRequest,
): Promise<{ fileName: string; bytes: ArrayBuffer }> {
  const scope = await requireImportScope(actor);

  if (request.kind === "structure") {
    if (!request.departmentId) {
      throw new ScorecardServiceError(
        "Select the department to generate a structure template for.",
        "VALIDATION_ERROR",
      );
    }

    assertCanViewDepartment(scope, request.departmentId);
    if (!scope.writableDepartmentIds.includes(request.departmentId)) assertCanCreateDepartmentScorecard(scope, request.departmentId);

    if (
      !Number.isInteger(request.fiscalYear) ||
      request.fiscalYear < 2000 ||
      request.fiscalYear > 2100
    ) {
      throw new ScorecardServiceError(
        "Select a fiscal year between 2000 and 2100.",
        "VALIDATION_ERROR",
      );
    }

    const department = await prisma.department.findUnique({
      where: { id: request.departmentId },
      select: { id: true, name: true },
    });

    if (!department) {
      throw new ScorecardServiceError("Department not found.", "NOT_FOUND");
    }

    const existing = await prisma.scorecard.findUnique({
      where: {
        departmentId_year: {
          departmentId: department.id,
          year: request.fiscalYear,
        },
      },
      select: {
        id: true,
        validatedAt: true,
        perspectives: {
          orderBy: { sortOrder: "asc" },
          select: {
            name: true,
            weight: true,
            objectives: {
              orderBy: { sortOrder: "asc" },
              select: {
                name: true,
                weight: true,
                activities: {
                  orderBy: { sortOrder: "asc" },
                  select: {
                    name: true,
                    weight: true,
                    unitOfMeasure: true,
                    direction: true,
                    targetMetricMode: true,
                    annualTarget: true,
                    baseline: true,
                    remark: true,
                    responsibleUnitLabels: true,
                    responsibleUnits: {
                      select: { department: { select: { name: true } } },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    const input: StructureTemplateInput = {
      departmentName: department.name,
      fiscalYear: request.fiscalYear,
      scorecardId: existing?.id ?? null,
      perspectives:
        existing?.perspectives.map((perspective) => ({
          name: perspective.name,
          weight: Number(perspective.weight),
          objectives: perspective.objectives.map((objective) => ({
            name: objective.name,
            weight: Number(objective.weight),
            activities: objective.activities.map((activity) => ({
              name: activity.name,
              weight: Number(activity.weight),
              unitOfMeasure: activity.unitOfMeasure,
              direction: activity.direction,
              targetMetricMode: activity.targetMetricMode,
              annualTarget: activity.annualTarget.toString(),
              baseline: activity.baseline.toString(),
              remark: activity.remark,
              responsibleUnits: [
                ...activity.responsibleUnits.map((unit) => unit.department.name),
                ...activity.responsibleUnitLabels,
              ],
            })),
          })),
        })) ?? [],
    };

    return {
      fileName: templateFileName("structure", input),
      bytes: await workbookToBuffer(buildStructureWorkbook(input)),
    };
  }

  if (!request.scorecardId) {
    throw new ScorecardServiceError(
      "Select the scorecard to generate a template for.",
      "VALIDATION_ERROR",
    );
  }

  const scorecard = await loadWritableScorecard(scope, request.scorecardId);
  const evaluated: EvaluatedScorecard = evaluateScorecard(
    scorecard,
    ALL_FISCAL_MONTH_INDEXES,
  );

  const existing =
    request.kind === "plans"
      ? await prisma.monthlyPlan.findMany({
          where: { scorecardId: scorecard.id, year: scorecard.year },
          select: { activityId: true, monthIndex: true, plannedValue: true },
        })
      : [];

  const existingActuals =
    request.kind === "actuals"
      ? await prisma.monthlyActual.findMany({
          where: { scorecardId: scorecard.id, OR: [{ year: scorecard.year, month: { gte: 7, lte: 12 } }, { year: scorecard.year + 1, month: { gte: 1, lte: 6 } }] },
          select: { activityId: true, month: true, actualValue: true },
        })
      : [];

  const planLookup = new Map(
    existing.map((plan) => [
      `${plan.activityId}:${plan.monthIndex}`,
      plan.plannedValue.toString(),
    ]),
  );

  const calendarMonthToIndex = new Map<number, FiscalMonthIndex>(
    FISCAL_MONTHS.map((month): [number, FiscalMonthIndex] => [
      month.calendarMonth,
      month.index,
    ]),
  );

  const actualLookup = new Map<string, string>();

  for (const actual of existingActuals) {
    const monthIndex = calendarMonthToIndex.get(actual.month);

    if (monthIndex !== undefined) {
      actualLookup.set(
        `${actual.activityId}:${monthIndex}`,
        actual.actualValue.toString(),
      );
    }
  }

  const activities: MonthlyActivityTemplateRow[] = [];

  for (const perspective of evaluated.perspectives) {
    for (const objective of perspective.objectives) {
      for (const activity of objective.activities) {
        const lookup = request.kind === "plans" ? planLookup : actualLookup;

        activities.push({
          id: activity.id,
          name: activity.name,
          perspectiveName: perspective.name,
          objectiveName: objective.name,
          unitOfMeasure: activity.unitOfMeasure,
          direction: activity.direction,
          targetMetricMode: activity.targetMetricMode,
          weight: activity.weight,
          monthly: Array.from({ length: 12 }, (_, monthIndex) => {
            const stored = lookup.get(`${activity.id}:${monthIndex}`);

            return stored === undefined ? null : stored;
          }),
        });
      }
    }
  }

  const input = {
    departmentName: scorecard.department.name,
    fiscalYear: scorecard.year,
    scorecardId: scorecard.id,
    activities,
    restrictionNote: evaluated.isValidated
      ? undefined
      : "This scorecard's structure is still a draft and has not been validated.",
  };

  return {
    fileName: templateFileName(request.kind, input),
    bytes: await workbookToBuffer(
      request.kind === "plans"
        ? buildPlansWorkbook(input)
        : buildActualsWorkbook(input),
    ),
  };
}

export { UPLOAD_LIMITS };
