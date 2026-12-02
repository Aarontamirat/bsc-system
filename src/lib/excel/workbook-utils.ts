import "server-only";

// exceljs ships CommonJS whose exports are assembled at runtime, so a named
// import of `Workbook` fails outside a bundler (e.g. the tsx scripts). Import
// the module object and read `Workbook` off it instead.
import ExcelJS, { type Cell, type Workbook, type Worksheet } from "exceljs";

import { TARGET_METRIC_MODES } from "@/lib/target-metric";
import { UNIT_OF_MEASURE_VALUES, UNIT_LABELS } from "@/lib/units";
import { TEMPLATE_SHEETS } from "@/lib/excel/types";
import { toDecimal } from "@/lib/bsc-calculations";

/**
 * Workbook construction helpers.
 *
 * Everything here is presentation: styling, dropdowns, sheet scaffolding and
 * serialisation. Business rules live in the import service, which re-validates
 * every cell of an uploaded file regardless of what the template allowed.
 */

export const UPLOAD_LIMITS = {
  /** Uploads larger than this are refused before the file is parsed. */
  maxBytes: 5 * 1024 * 1024,
  maxSheets: 12,
  maxRowsPerSheet: 5000,
  /** Rows carrying data that a single import may contain. */
  maxImportRows: 2000,
  /**
   * Blank rows below the data that still receive dropdown validation, so an
   * administrator can append rows by hand. Bounded because every validated row
   * is materialised in the file.
   */
  validationHeadroom: 60,
  maxValidatedRows: 500,
} as const;

const CURRENCY_FORMAT = "#,##0.00";
const NUMBER_FORMAT = "#,##0.####";

export function createWorkbook(): Workbook {
  const workbook = new ExcelJS.Workbook();

  workbook.creator = "BSC System";
  workbook.lastModifiedBy = "BSC System";
  workbook.created = new Date();
  workbook.modified = new Date();

  return workbook;
}

export type InstructionSection = {
  heading: string;
  lines: string[];
};

/**
 * The instructions sheet every generated workbook opens on. It doubles as the
 * place where the trusted context (department, fiscal year, scorecard id) is
 * written down for the administrator.
 */
export function addInstructionsSheet(
  workbook: Workbook,
  title: string,
  sections: InstructionSection[],
): Worksheet {
  const sheet = workbook.addWorksheet(TEMPLATE_SHEETS.instructions);

  sheet.getColumn(1).width = 118;
  sheet.views = [{ state: "frozen", ySplit: 2 }];

  const heading = sheet.addRow([title]);
  heading.font = { bold: true, size: 14 };
  heading.height = 22;

  sheet.addRow([]);

  for (const section of sections) {
    const headingRow = sheet.addRow([section.heading]);
    headingRow.font = { bold: true, size: 11 };

    for (const line of section.lines) {
      const row = sheet.addRow([line]);
      row.alignment = { wrapText: true, vertical: "top" };
    }

    sheet.addRow([]);
  }

  return sheet;
}

/**
 * A machine-readable context block. The importer compares it against the
 * selection made in the application so a workbook exported for one scorecard
 * can never be applied to another by accident.
 */
export function addContextSheet(
  workbook: Workbook,
  entries: { label: string; value: string }[],
): Worksheet {
  const sheet = workbook.addWorksheet(TEMPLATE_SHEETS.context);

  sheet.getColumn(1).width = 24;
  sheet.getColumn(2).width = 48;
  sheet.state = "hidden";

  sheet.addRow(["Field", "Value"]).font = { bold: true };

  for (const entry of entries) {
    sheet.addRow([entry.label, entry.value]);
  }

  return sheet;
}

export function addHeaderRow(
  sheet: Worksheet,
  headers: string[],
  widths?: number[],
): void {
  const row = sheet.addRow(headers);

  row.font = { bold: true };
  row.height = 20;
  row.alignment = { vertical: "middle" };

  headers.forEach((_, index) => {
    sheet.getColumn(index + 1).width = widths?.[index] ?? 18;
  });

  sheet.views = [{ state: "frozen", ySplit: 1 }];
}

/** Hidden sheet holding the values the unit-of-measure dropdown offers. */
export function addListSheet(workbook: Workbook): Worksheet {
  const sheet = workbook.addWorksheet(TEMPLATE_SHEETS.lists);

  sheet.getColumn(1).width = 20;
  sheet.getColumn(2).width = 30;
  sheet.state = "hidden";

  sheet.addRow(["Unit code", "Meaning"]).font = { bold: true };

  for (const unit of UNIT_OF_MEASURE_VALUES) {
    sheet.addRow([unit, UNIT_LABELS[unit]]);
  }

  return sheet;
}

function unitListReference(): string {
  const last = UNIT_OF_MEASURE_VALUES.length + 1;

  return `${TEMPLATE_SHEETS.lists}!$A$2:$A$${last}`;
}

/**
 * Attaches an Excel dropdown to a column. The dropdown is a convenience for
 * the administrator, never a rule: the server validates the same values again.
 */
export function applyUnitValidation(
  sheet: Worksheet,
  columnNumber: number,
  rows: number,
): void {
  for (let row = 2; row <= rows; row += 1) {
    const cell = sheet.getCell(row, columnNumber);

    cell.dataValidation = {
      type: "list",
      allowBlank: false,
      formulae: [unitListReference()],
      showErrorMessage: true,
      errorStyle: "error",
      errorTitle: "Unknown unit of measure",
      error: "Choose one of the units listed on the hidden Lists sheet.",
      promptTitle: "Unit of measure",
      prompt:
        "PERCENT, COUNT, NUMBER, MINUTE, HOUR or ETB. ETB is Ethiopian Birr.",
      showInputMessage: true,
    };
  }
}

/**
 * Direction is optional. The dropdown offers the two plain-language labels;
 * the importer also accepts the enum codes and the common synonyms, so a
 * hand-typed cell is not rejected for spelling.
 */
export function applyDirectionValidation(
  sheet: Worksheet,
  columnNumber: number,
  rows: number,
): void {
  for (let row = 2; row <= rows; row += 1) {
    const cell = sheet.getCell(row, columnNumber);

    cell.dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: ['"Higher is better,Lower is better"'],
      showErrorMessage: true,
      errorStyle: "warning",
      errorTitle: "Unrecognised direction",
      error:
        'Use "Higher is better" or "Lower is better". Leave the cell blank to default to higher-is-better.',
      promptTitle: "Measurement direction",
      prompt:
        "Higher is better (↑) or lower is better (↓). Blank defaults to higher-is-better.",
      showInputMessage: true,
    };
  }
}

export function applyTargetMetricModeValidation(
  sheet: Worksheet,
  columnNumber: number,
  rows: number,
): void {
  const listFormula = `"${TARGET_METRIC_MODES.join(",")}"`;

  for (let row = 2; row <= rows; row += 1) {
    sheet.getCell(row, columnNumber).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: [listFormula],
      showErrorMessage: true,
      errorStyle: "stop",
      errorTitle: "Unknown target metric method",
      error: "Choose a method from the dropdown or leave the cell blank for PERIODIC.",
    };
  }
}

/**
 * A teaching sheet showing a tiny worked example. It is deliberately named
 * "Examples" so the importer never mistakes it for data: every parser reads
 * only the specific data sheets by name.
 */
export function addExamplesSheet(
  workbook: Workbook,
  title: string,
  headers: string[],
  rows: (string | number | null)[][],
  extraLines: string[] = [],
): Worksheet {
  const sheet = workbook.addWorksheet(TEMPLATE_SHEETS.examples);

  headers.forEach((_, index) => {
    sheet.getColumn(index + 1).width = index === 0 ? 34 : 22;
  });

  const heading = sheet.addRow([title]);
  heading.font = { bold: true, size: 13 };
  heading.height = 20;

  const note = sheet.addRow([
    "This sheet is an example only. Nothing on it is imported — enter your real data on the labelled data sheets.",
  ]);
  note.font = { italic: true, color: { argb: "FF64748B" } };

  sheet.addRow([]);

  const headerRow = sheet.addRow(headers);
  headerRow.font = { bold: true };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FFE2E8F0" },
  };

  for (const row of rows) {
    sheet.addRow(row);
  }

  if (extraLines.length > 0) {
    sheet.addRow([]);

    for (const line of extraLines) {
      const row = sheet.addRow([line]);
      row.alignment = { wrapText: true, vertical: "top" };
    }
  }

  return sheet;
}

export function applyNumberValidation(
  sheet: Worksheet,
  columnNumber: number,
  rows: number,
  bounds: { min: number; max: number; title: string; prompt: string },
): void {
  for (let row = 2; row <= rows; row += 1) {
    const cell = sheet.getCell(row, columnNumber);

    cell.dataValidation = {
      type: "decimal",
      operator: "between",
      allowBlank: true,
      formulae: [bounds.min, bounds.max],
      showErrorMessage: true,
      errorStyle: "error",
      errorTitle: bounds.title,
      error: `Enter a number between ${bounds.min} and ${bounds.max}.`,
      promptTitle: bounds.title,
      prompt: bounds.prompt,
      showInputMessage: true,
    };
  }
}

export function styleReferenceColumn(
  sheet: Worksheet,
  columnNumber: number,
  rowCount: number,
): void {
  for (let row = 2; row <= rowCount; row += 1) {
    const cell = sheet.getCell(row, columnNumber);

    cell.font = { color: { argb: "FF64748B" } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFF1F5F9" },
    };
  }
}

export function styleMonthColumns(
  sheet: Worksheet,
  firstColumn: number,
  lastColumn: number,
  rows: number,
  unitOfMeasureByRow: (string | null | undefined)[],
): void {
  for (let row = 2; row <= rows; row += 1) {
    const unit = unitOfMeasureByRow[row] ?? null;

    for (let column = firstColumn; column <= lastColumn; column += 1) {
      const cell: Cell = sheet.getCell(row, column);

      cell.numFmt = unit === "ETB" ? CURRENCY_FORMAT : NUMBER_FORMAT;
      cell.alignment = { horizontal: "right" };
    }
  }
}

export function writeNumberCell(
  sheet: Worksheet,
  row: number,
  column: number,
  value: number | string | null,
  unitOfMeasure?: string,
): void {
  const cell = sheet.getCell(row, column);

  if (value === null || value === undefined) {
    cell.value = null;
    return;
  }

  // Excel numeric cells preserve only 15 significant digits. Keep larger
  // exact decimals as text so a downloaded template can be imported unchanged.
  if (typeof value === "string") {
    const decimal = toDecimal(value);
    cell.value = decimal.precision() <= 15 ? decimal.toNumber() : value;
  } else cell.value = value;
  cell.numFmt = unitOfMeasure === "ETB" ? CURRENCY_FORMAT : NUMBER_FORMAT;
}

export function writeTextCell(
  sheet: Worksheet,
  row: number,
  column: number,
  value: string | null,
): void {
  sheet.getCell(row, column).value = value ?? null;
}

export function setAutoFilter(sheet: Worksheet, columns: number): void {
  if (sheet.rowCount < 1) {
    return;
  }

  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: columns },
  };
}

export async function workbookToBuffer(
  workbook: Workbook,
): Promise<ArrayBuffer> {
  return workbook.xlsx.writeBuffer();
}
