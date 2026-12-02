import assert from "node:assert/strict";

// See src/lib/excel/parsing.ts — exceljs must be read off its default export.
import ExcelJS, { type DataValidation, type Workbook } from "exceljs";

import {
  ImportFormatError,
  SheetTable,
  assertLooksLikeXlsx,
  assertUploadSize,
  loadWorkbook,
  parseMonthColumnHeader,
  parseNumberText,
  readCell,
  readWorkbookContext,
} from "../src/lib/excel/parsing";
import {
  buildActualsWorkbook,
  buildPlansWorkbook,
  buildStructureWorkbook,
  isValidWorkbookKey,
  templateFileName,
  type MonthlyTemplateInput,
  type StructureTemplateInput,
} from "../src/lib/excel/templates";
import {
  UPLOAD_LIMITS,
  workbookToBuffer,
} from "../src/lib/excel/workbook-utils";
import {
  MONTHLY_COLUMNS,
  STRUCTURE_COLUMNS,
  TEMPLATE_SHEETS,
} from "../src/lib/excel/types";
import { TARGET_METRIC_MODES } from "../src/lib/target-metric";

/**
 * Excel workflow verification.
 *
 * Exercises the parts of the administrator Excel feature that must not be taken
 * on trust: the generated workbooks (round-tripped through real .xlsx bytes),
 * the untrusted-input readers, and the refusal paths.
 *
 * It needs no database and no environment variables, so it can run anywhere:
 *
 *   npm run test:excel
 */

const FISCAL_YEAR = 2027;

/** ExcelJS types `writeBuffer()` as its own `ArrayBuffer` alias. */
async function bytesOf(workbook: Workbook): Promise<ArrayBuffer> {
  return (await workbookToBuffer(workbook)) as ArrayBuffer;
}

function asBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer as ArrayBuffer;
}

/* -------------------------------------------------------------------------- */
/* 1. Structure workbook round trip                                           */
/* -------------------------------------------------------------------------- */

const structureInput: StructureTemplateInput = {
  departmentName: "Finance & Planning",
  fiscalYear: FISCAL_YEAR,
  scorecardId: null,
  perspectives: [
    {
      name: "Financial",
      weight: 60,
      objectives: [
        {
          name: "Budget execution",
          weight: 100,
          activities: [
            {
              name: "Budget utilisation",
              weight: 70,
              unitOfMeasure: "ETB",
              targetMetricMode: "CUMULATIVE_DELTA",
              annualTarget: 1500000.5,
              baseline: 900000,
              remark: "Quarterly review",
              responsibleUnits: ["Finance & Planning", "Operations"],
            },
            {
              name: "Reporting timeliness",
              weight: 30,
              unitOfMeasure: "PERCENT",
              annualTarget: 95,
              baseline: null,
              remark: null,
              responsibleUnits: [],
            },
          ],
        },
      ],
    },
    {
      name: "Customer",
      weight: 40,
      objectives: [
        {
          name: "Service quality",
          weight: 100,
          activities: [
            {
              name: "Complaint resolution",
              weight: 100,
              unitOfMeasure: "COUNT",
              annualTarget: 240,
              baseline: 200,
              remark: null,
              responsibleUnits: ["Operations"],
            },
          ],
        },
      ],
    },
  ],
};

async function verifyStructureWorkbook(): Promise<void> {
  const generated = buildStructureWorkbook(structureInput);
  const bytes = new Uint8Array(await bytesOf(generated));

  assertLooksLikeXlsx(bytes, "structure.xlsx");

  const workbook = await loadWorkbook(asBuffer(bytes));
  const sheetNames = workbook.worksheets.map((sheet) => sheet.name);

  for (const required of [
    TEMPLATE_SHEETS.instructions,
    TEMPLATE_SHEETS.context,
    TEMPLATE_SHEETS.lists,
    TEMPLATE_SHEETS.perspectives,
    TEMPLATE_SHEETS.objectives,
    TEMPLATE_SHEETS.activities,
  ]) {
    assert.ok(
      sheetNames.includes(required),
      `The structure workbook must contain a "${required}" sheet.`,
    );
  }

  // The trusted context survives the round trip — this is what stops a workbook
  // generated for one department being applied to another.
  const context = readWorkbookContext(workbook);

  assert.ok(context, "The structure workbook must carry a readable context.");
  assert.equal(context.department, "Finance & Planning");
  assert.equal(context.fiscalYear, FISCAL_YEAR);
  assert.equal(context.scorecardId, "not yet created");

  // Reference data stays hidden: it is not something an administrator should be
  // entering values into.
  const hiddenNames = workbook.worksheets
    .filter((sheet) => sheet.state === "hidden")
    .map((sheet) => sheet.name)
    .sort();

  assert.deepEqual(
    hiddenNames,
    [TEMPLATE_SHEETS.context, TEMPLATE_SHEETS.lists].sort(),
  );

  const perspectives = SheetTable.from(workbook, TEMPLATE_SHEETS.perspectives);

  perspectives.requireHeaders([
    STRUCTURE_COLUMNS.perspectiveKey,
    STRUCTURE_COLUMNS.perspectiveName,
    STRUCTURE_COLUMNS.perspectiveWeight,
  ]);

  const perspectiveRows: {
    key: string | null;
    name: string | null;
    weight: number | null;
  }[] = [];

  perspectives.eachRow((row) => {
    perspectiveRows.push({
      key: row.text(STRUCTURE_COLUMNS.perspectiveKey),
      name: row.text(STRUCTURE_COLUMNS.perspectiveName),
      weight: row.number(STRUCTURE_COLUMNS.perspectiveWeight),
    });

    assert.deepEqual(
      row.issues,
      [],
      "A generated perspective row must be readable without issues.",
    );
  });

  assert.deepEqual(perspectiveRows, [
    { key: "P1", name: "Financial", weight: 60 },
    { key: "P2", name: "Customer", weight: 40 },
  ]);

  // Workbook keys link the three sheets; every parent reference must resolve to
  // a key that actually exists on the sheet above it.
  const objectives = SheetTable.from(workbook, TEMPLATE_SHEETS.objectives);
  const objectiveRows: { key: string | null; parent: string | null }[] = [];

  objectives.eachRow((row) => {
    objectiveRows.push({
      key: row.text(STRUCTURE_COLUMNS.objectiveKey),
      parent: row.text(STRUCTURE_COLUMNS.objectiveParentKey),
    });
  });

  assert.deepEqual(objectiveRows, [
    { key: "O1", parent: "P1" },
    { key: "O2", parent: "P2" },
  ]);

  const activities = SheetTable.from(workbook, TEMPLATE_SHEETS.activities);
  const activityRows: { key: string | null; parent: string | null }[] = [];
  const responsibleUnits: string[] = [];
  const units: string[] = [];
  const directions: (string | null)[] = [];

  activities.eachRow((row) => {
    activityRows.push({
      key: row.text(STRUCTURE_COLUMNS.activityKey),
      parent: row.text(STRUCTURE_COLUMNS.activityParentKey),
    });

    responsibleUnits.push(
      row.text(STRUCTURE_COLUMNS.activityResponsibleUnits) ?? "",
    );

    units.push(row.text(STRUCTURE_COLUMNS.activityUnit) ?? "");
    directions.push(row.text(STRUCTURE_COLUMNS.activityDirection));
  });

  // Direction defaults to higher-is-better when not supplied, so a template
  // built from legacy data still describes every indicator honestly.
  assert.deepEqual(directions, [
    "Higher is better",
    "Higher is better",
    "Higher is better",
  ]);

  assert.deepEqual(activityRows, [
    { key: "A1", parent: "O1" },
    { key: "A2", parent: "O1" },
    { key: "A3", parent: "O2" },
  ]);

  assert.deepEqual(responsibleUnits, [
    "Finance & Planning; Operations",
    "",
    "Operations",
  ]);

  assert.deepEqual(units, ["ETB", "PERCENT", "COUNT"]);

  const activitySheet = workbook.getWorksheet(TEMPLATE_SHEETS.activities);
  assert.ok(activitySheet);
  assert.equal(
    activitySheet.getCell("K1").value,
    STRUCTURE_COLUMNS.activityTargetMetricMode,
  );
  assert.equal(activitySheet.getCell("K2").value, "CUMULATIVE_DELTA");
  assert.equal(activitySheet.getCell("K3").value, "PERIODIC");

  for (const row of [2, activityRows.length + 2]) {
    const validation: DataValidation | undefined =
      activitySheet.getCell(row, 11).dataValidation;
    assert.ok(validation);
    assert.equal(validation.type, "list");
    assert.equal(validation.allowBlank, true);
    assert.deepEqual(validation.formulae, [`"${TARGET_METRIC_MODES.join(",")}"`]);
  }

  const perspectiveKeys = new Set(perspectiveRows.map((row) => row.key));
  const objectiveKeys = new Set(objectiveRows.map((row) => row.key));

  for (const row of objectiveRows) {
    assert.ok(
      perspectiveKeys.has(row.parent),
      `Objective ${row.key} must reference a real perspective key.`,
    );
  }

  for (const row of activityRows) {
    assert.ok(
      objectiveKeys.has(row.parent),
      `Activity ${row.key} must reference a real objective key.`,
    );
  }

  // ETB amounts carry two decimals so a monetary target is never truncated by
  // the sheet's own number format.
  const generatedActivities = generated.getWorksheet(
    TEMPLATE_SHEETS.activities,
  );

  assert.ok(generatedActivities, "The generated workbook must be inspectable.");
  assert.equal(generatedActivities.getCell(2, 6).value, "Higher is better");
  assert.equal(generatedActivities.getCell(2, 7).value, 1500000.5);
  assert.equal(generatedActivities.getCell(2, 7).numFmt, "#,##0.00");

  assert.ok(isValidWorkbookKey("P1"));
  assert.ok(!isValidWorkbookKey("1P"), "A key may not start with a digit.");
  assert.ok(!isValidWorkbookKey("has space"), "A key may not contain a space.");
  assert.ok(!isValidWorkbookKey(""), "A key may not be empty.");

  assert.equal(
    templateFileName("structure", structureInput),
    "structure-finance-planning-fy2027.xlsx",
  );
}

/* -------------------------------------------------------------------------- */
/* 2. Monthly workbook round trip                                             */
/* -------------------------------------------------------------------------- */

const monthlyInput: MonthlyTemplateInput = {
  departmentName: "Finance & Planning",
  fiscalYear: FISCAL_YEAR,
  scorecardId: "sc-123",
  restrictionNote: "Period M1 is locked.",
  activities: [
    {
      id: "activity-1",
      name: "Budget utilisation",
      perspectiveName: "Financial",
      objectiveName: "Budget execution",
      unitOfMeasure: "ETB",
      direction: "LOWER_IS_BETTER",
      weight: 70,
      monthly: [
        120000.25,
        null,
        0,
        98000.5,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
      ],
    },
  ],
};

async function verifyMonthlyWorkbooks(): Promise<void> {
  const plans = await loadWorkbook(
    await bytesOf(buildPlansWorkbook(monthlyInput)),
  );

  const plansSheet = SheetTable.from(plans, TEMPLATE_SHEETS.plans);

  plansSheet.requireHeaders([
    MONTHLY_COLUMNS.activityId,
    MONTHLY_COLUMNS.activityName,
    MONTHLY_COLUMNS.unit,
  ]);

  const headers = plansSheet.headerTexts();
  const monthHeaders = headers.filter(
    (header) => parseMonthColumnHeader(header) !== null,
  );

  assert.equal(
    monthHeaders.length,
    12,
    "A monthly workbook must offer twelve fiscal month columns.",
  );

  monthHeaders.forEach((header, index) => {
    assert.deepEqual(
      parseMonthColumnHeader(header),
      { fiscalYear: FISCAL_YEAR, monthIndex: index },
      `Month column ${index + 1} must identify fiscal month M${index + 1}.`,
    );
  });

  const rows: { id: string | null; values: (number | null)[] }[] = [];

  plansSheet.eachRow((row) => {
    rows.push({
      id: row.text(MONTHLY_COLUMNS.activityId),
      values: monthHeaders.map((header) => row.number(header)),
    });

    assert.deepEqual(
      row.issues,
      [],
      "A generated monthly row must be readable without issues.",
    );
  });

  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, "activity-1");

  // A blank month stays blank — it must never be read back as a zero, because a
  // zero is a real entry that locks the field.
  assert.deepEqual(rows[0].values, [
    120000.25,
    null,
    0,
    98000.5,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
  ]);

  const plansContext = readWorkbookContext(plans);

  assert.ok(plansContext);
  assert.equal(plansContext.scorecardId, "sc-123");
  assert.equal(plansContext.department, "Finance & Planning");

  // Actuals workbooks additionally state which months are already recorded, so
  // an administrative correction is a deliberate act rather than a surprise.
  const actuals = await loadWorkbook(
    await bytesOf(buildActualsWorkbook(monthlyInput)),
  );

  const actualsSheet = SheetTable.from(actuals, TEMPLATE_SHEETS.actuals);

  actualsSheet.requireHeaders([MONTHLY_COLUMNS.recorded]);

  const recorded: string[] = [];

  actualsSheet.eachRow((row) => {
    recorded.push(row.text(MONTHLY_COLUMNS.recorded) ?? "");
  });

  assert.deepEqual(recorded, ["Jul, Sep, Oct"]);

  const instructions = actuals.getWorksheet(TEMPLATE_SHEETS.instructions);

  assert.ok(instructions, "The actuals workbook must carry instructions.");

  let instructionText = "";

  instructions.eachRow((row) => {
    row.eachCell((cell) => {
      const read = readCell(cell);

      if (read.kind === "text") {
        instructionText += `${read.value}\n`;
      }
    });
  });

  assert.ok(
    instructionText.includes("Period M1 is locked."),
    "The restriction note must appear in the instructions sheet.",
  );

  assert.ok(
    instructionText.includes(MONTHLY_COLUMNS.activityId),
    "The instructions must explain how rows are matched.",
  );
}

/* -------------------------------------------------------------------------- */
/* 3. Untrusted input readers                                                 */
/* -------------------------------------------------------------------------- */

type CollectedRow = {
  weight: number | null;
  target: number | null;
  issues: { field: string | null; reason: string }[];
};

async function verifyReaders(): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Values");

  sheet.getCell(1, 1).value = "Weight %";
  sheet.getCell(1, 2).value = "Annual Target";

  sheet.getCell(2, 1).value = 25;
  sheet.getCell(2, 2).value = 1000;

  // A formula is never evaluated, even though ExcelJS carries a cached result.
  sheet.getCell(3, 1).value = { formula: "B2*2", result: 2000 };
  sheet.getCell(3, 2).value = 500;

  // Free text in a numeric column is an error, never a silent zero.
  sheet.getCell(4, 1).value = "abc";
  sheet.getCell(4, 2).value = 200;

  // A spreadsheet error value is surfaced rather than dropped.
  sheet.getCell(5, 1).value = { error: "#DIV/0!" };
  sheet.getCell(5, 2).value = 300;

  // Row 6 leaves the required column blank.
  sheet.getCell(6, 2).value = 400;

  // A percent-formatted cell is read as the percentage it displays, and an
  // ambiguous thousands separator is rejected rather than guessed at.
  sheet.getCell(7, 1).value = 0.8;
  sheet.getCell(7, 1).numFmt = "0%";
  sheet.getCell(7, 2).value = "1,5";

  // A well-formed thousands separator is accepted.
  sheet.getCell(8, 1).value = 10;
  sheet.getCell(8, 2).value = "1,234.5";

  const reloaded = await loadWorkbook(await bytesOf(workbook));
  const table = SheetTable.from(reloaded, "Values");

  table.requireHeaders(["Weight %", "Annual Target"]);

  assert.ok(
    !table.hasHeader("Not A Column"),
    "An absent header must not be reported as present.",
  );

  const collected = new Map<number, CollectedRow>();

  table.eachRow((row) => {
    collected.set(row.rowNumber, {
      weight: row.number("Weight %", { required: true }),
      target: row.number("Annual Target"),
      issues: row.issues.map((issue) => ({
        field: issue.field,
        reason: issue.reason,
      })),
    });
  });

  assert.equal(collected.size, 7, "Only filled rows should be visited.");

  assert.deepEqual(collected.get(2), {
    weight: 25,
    target: 1000,
    issues: [],
  });

  assert.equal(collected.get(3)?.weight, null);
  assert.match(
    collected.get(3)?.issues[0]?.reason ?? "",
    /formula/i,
    "A formula cell must be reported as a formula, never evaluated.",
  );
  assert.equal(
    collected.get(3)?.issues[0]?.field,
    "Weight %",
    "An issue must name the column it came from.",
  );

  assert.equal(collected.get(4)?.weight, null);
  assert.match(collected.get(4)?.issues[0]?.reason ?? "", /plain number/i);

  assert.equal(collected.get(5)?.weight, null);
  assert.match(collected.get(5)?.issues[0]?.reason ?? "", /#DIV\/0!/);

  assert.equal(collected.get(6)?.weight, null);
  assert.match(collected.get(6)?.issues[0]?.reason ?? "", /required/i);
  assert.equal(collected.get(6)?.target, 400);

  assert.equal(collected.get(7)?.weight, 80);
  assert.equal(collected.get(7)?.target, null);
  assert.match(collected.get(7)?.issues[0]?.reason ?? "", /plain number/i);

  assert.equal(collected.get(8)?.target, 1234.5);
  assert.deepEqual(collected.get(8)?.issues, []);

  // Every issue must be traceable to a sheet, a row and a column.
  for (const [rowNumber, row] of collected) {
    for (const issue of row.issues) {
      assert.equal(issue.field !== null, true);
      assert.ok(rowNumber >= 2);
    }
  }

  assert.equal(parseNumberText("1234.5"), 1234.5);
  assert.equal(parseNumberText("  %80  "), 80);
  assert.equal(parseNumberText("ETB 1500"), 1500);
  assert.equal(parseNumberText("1,234,567.89"), 1234567.89);
  assert.equal(parseNumberText("1,5"), null);
  assert.equal(parseNumberText("(500)"), null);
  assert.equal(parseNumberText(""), null);
  assert.equal(parseNumberText("12%"), 12);

  assert.deepEqual(parseMonthColumnHeader("FY2027-M3 · September 2027"), {
    fiscalYear: 2027,
    monthIndex: 2,
  });
  assert.deepEqual(parseMonthColumnHeader("M12"), {
    fiscalYear: null,
    monthIndex: 11,
  });
  assert.equal(parseMonthColumnHeader("M13"), null);
  assert.equal(parseMonthColumnHeader("Annual Target"), null);
}

/* -------------------------------------------------------------------------- */
/* 4. Refusals                                                                */
/* -------------------------------------------------------------------------- */

async function verifyRefusals(): Promise<void> {
  assert.throws(
    () =>
      assertLooksLikeXlsx(new Uint8Array([0x25, 0x50, 0x44, 0x46]), "a.pdf"),
    ImportFormatError,
    "A non-zip upload must be refused.",
  );

  assert.throws(
    () =>
      assertLooksLikeXlsx(new Uint8Array([0x50, 0x4b, 0x03, 0x04]), "a.xlsm"),
    ImportFormatError,
    "A macro-enabled workbook must be refused.",
  );

  assert.throws(
    () => assertUploadSize(UPLOAD_LIMITS.maxBytes + 1),
    ImportFormatError,
    "An oversized upload must be refused.",
  );

  assert.doesNotThrow(() => assertUploadSize(UPLOAD_LIMITS.maxBytes));

  const notAWorkbook = new TextEncoder().encode("not a workbook");

  await assert.rejects(
    () => loadWorkbook(asBuffer(notAWorkbook)),
    ImportFormatError,
    "An unreadable workbook must be refused.",
  );

  await assert.rejects(
    async () => loadWorkbook(await bytesOf(new ExcelJS.Workbook())),
    ImportFormatError,
    "A workbook with no worksheets must be refused.",
  );

  assert.throws(
    () => SheetTable.from(new ExcelJS.Workbook(), TEMPLATE_SHEETS.perspectives),
    ImportFormatError,
    "A missing sheet must be refused.",
  );

  // Refusal messages stay actionable and never leak parser internals.
  try {
    await loadWorkbook(asBuffer(notAWorkbook));

    assert.fail("Expected the unreadable workbook to be refused.");
  } catch (error) {
    assert.ok(error instanceof ImportFormatError);

    assert.ok(
      !/at .*:\d+:\d+/.test(error.message),
      "A refusal message must not contain a stack trace.",
    );

    assert.ok(
      !/zip|xml|EOCD|central directory|inflate/i.test(error.message),
      "A refusal message must not describe the parser's internals.",
    );
  }
}

async function main(): Promise<void> {
  console.log("Verifying the Excel workflows...");

  await verifyStructureWorkbook();
  console.log("  structure workbook round trip   OK");

  await verifyMonthlyWorkbooks();
  console.log("  monthly workbook round trip     OK");

  await verifyReaders();
  console.log("  untrusted input readers         OK");

  await verifyRefusals();
  console.log("  refusal paths                   OK");

  console.log("Excel workflow verification completed successfully.");
}

main().catch((error: unknown) => {
  console.error("Excel workflow verification failed.");

  if (error instanceof Error) {
    console.error(error.message);
  } else {
    console.error(error);
  }

  process.exitCode = 1;
});
