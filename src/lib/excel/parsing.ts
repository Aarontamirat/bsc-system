import "server-only";

// exceljs ships CommonJS whose exports are assembled at runtime, so a named
// import of `Workbook` fails outside a bundler (e.g. the tsx scripts). Import
// the module object and read `Workbook` off it instead.
import ExcelJS, { type Cell, type Workbook, type Worksheet } from "exceljs";

import { TEMPLATE_SHEETS, CONTEXT_KEYS, type ImportIssue } from "@/lib/excel/types";
import { UPLOAD_LIMITS } from "@/lib/excel/workbook-utils";
import { toDecimal } from "@/lib/bsc-calculations";
import { storedBscValue } from "@/lib/bsc-input";

/**
 * Reading an uploaded workbook.
 *
 * Everything in this file treats the uploaded file as untrusted input:
 *
 *  - the file must look like a zip container (`.xlsx`) and may not be a
 *    macro-enabled workbook;
 *  - formulas are *rejected*, never evaluated: ExcelJS exposes a formula cell's
 *    last cached `result`, and trusting that would mean trusting a value the
 *    uploader's spreadsheet calculated, not a value the uploader entered;
 *  - no cell is coerced silently. Anything that is not a plain number becomes a
 *    row-level error the administrator can act on.
 */

/** A problem that makes the whole workbook unusable, phrased for the user. */
export class ImportFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImportFormatError";
  }
}

const ZIP_MAGIC = [0x50, 0x4b];

export function assertLooksLikeXlsx(
  bytes: Uint8Array,
  fileName: string,
): void {
  if (fileName.toLowerCase().endsWith(".xlsm")) {
    throw new ImportFormatError(
      "Macro-enabled workbooks (.xlsm) are not accepted. Open the file in Excel and save it as a plain .xlsx workbook first.",
    );
  }

  if (bytes.byteLength < 4) {
    throw new ImportFormatError("The uploaded file is empty.");
  }

  if (bytes[0] !== ZIP_MAGIC[0] || bytes[1] !== ZIP_MAGIC[1]) {
    throw new ImportFormatError(
      "The uploaded file is not an .xlsx workbook. Download the template, fill it in, and upload that file — other formats such as .csv, .xls or PDF are not supported.",
    );
  }
}

export function assertUploadSize(byteLength: number): void {
  if (byteLength > UPLOAD_LIMITS.maxBytes) {
    const limitInMb = Math.round(UPLOAD_LIMITS.maxBytes / (1024 * 1024));

    throw new ImportFormatError(
      `The uploaded workbook is larger than ${limitInMb} MB. Split it into smaller files and import them one at a time.`,
    );
  }
}

export async function loadWorkbook(buffer: ArrayBuffer): Promise<Workbook> {
  const workbook = new ExcelJS.Workbook();

  try {
    await workbook.xlsx.load(buffer);
  } catch {
    // Never surface the parser's own error: it can name internal zip entries.
    throw new ImportFormatError(
      "This workbook could not be read. Re-open it in Excel, save it again as .xlsx, and try once more.",
    );
  }

  if (workbook.worksheets.length === 0) {
    throw new ImportFormatError("The workbook contains no worksheets.");
  }

  if (workbook.worksheets.length > UPLOAD_LIMITS.maxSheets) {
    throw new ImportFormatError(
      "The workbook contains more worksheets than this import supports. Remove the extra sheets and upload it again.",
    );
  }

  return workbook;
}

export function assertRowBudget(workbook: Workbook): number {
  let total = 0;

  for (const sheet of workbook.worksheets) {
    if (sheet.rowCount > UPLOAD_LIMITS.maxRowsPerSheet) {
      throw new ImportFormatError(
        `The "${sheet.name}" sheet contains more than ${UPLOAD_LIMITS.maxRowsPerSheet} rows. Reduce the sheet and upload it again.`,
      );
    }

    total += sheet.rowCount;
  }

  return total;
}

/* -------------------------------------------------------------------------- */
/* CELL READING                                                               */
/* -------------------------------------------------------------------------- */

export type CellRead =
  | { kind: "empty" }
  | { kind: "text"; value: string }
  | { kind: "number"; value: number }
  | { kind: "formula" }
  | { kind: "error"; value: string };

function percentFormatted(cell: Cell): boolean {
  return typeof cell.numFmt === "string" && cell.numFmt.includes("%");
}

/**
 * Reads one cell without evaluating anything.
 *
 * A numerically formatted percentage cell is scaled to the percentage it
 * displays (0.8 shown as 80% is read as 80), because that is what the
 * administrator sees and means.
 */
export function readCell(cell: Cell): CellRead {
  const value = cell.value;

  if (value === null || value === undefined) {
    return { kind: "empty" };
  }

  if (typeof value === "string") {
    const trimmed = value.trim();

    return trimmed ? { kind: "text", value: trimmed } : { kind: "empty" };
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      return { kind: "error", value: "#NUM!" };
    }

    return {
      kind: "number",
      value: percentFormatted(cell) ? toDecimal(value).mul(100).toNumber() : value,
    };
  }

  if (typeof value === "boolean") {
    return { kind: "text", value: value ? "TRUE" : "FALSE" };
  }

  if (value instanceof Date) {
    return { kind: "text", value: value.toISOString() };
  }

  if (typeof value === "object") {
    if ("formula" in value || "sharedFormula" in value) {
      return { kind: "formula" };
    }

    if ("richText" in value) {
      const text = value.richText
        .map((part) => part.text)
        .join("")
        .trim();

      return text ? { kind: "text", value: text } : { kind: "empty" };
    }

    if ("hyperlink" in value && "text" in value) {
      const text = String(value.text).trim();

      return text ? { kind: "text", value: text } : { kind: "empty" };
    }

    if ("error" in value) {
      return { kind: "error", value: String(value.error) };
    }
  }

  return { kind: "empty" };
}

/**
 * Parses a plain number written by a human.
 *
 * Thousands separators are accepted only when they group correctly, so "1,5"
 * is reported as an error rather than silently read as 15.
 */
export function parseDecimalText(raw: string): string | null {
  let text = raw.trim();

  if (!text) {
    return null;
  }

  // A percent sign may be written on either side: "12%" or "%80".
  text = text.replace(/^%|%$/, "").trim();

  text = text.replace(/^ETB\b/i, "").trim();

  if (!text || text.startsWith("(")) {
    return null;
  }

  if (text.includes(",")) {
    if (!/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(text)) {
      return null;
    }

    text = text.replace(/,/g, "");
  }

  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(text)) {
    return null;
  }

  return toDecimal(text).toString();
}

export function parseNumberText(raw: string): number | null {
  const parsed = parseDecimalText(raw);
  if (parsed === null) return null;
  const number = Number(parsed);
  return Number.isFinite(number) ? number : null;
}

/* -------------------------------------------------------------------------- */
/* SHEET ACCESS                                                               */
/* -------------------------------------------------------------------------- */

export function findSheet(
  workbook: Workbook,
  sheetName: string,
): Worksheet | null {
  const target = sheetName.trim().toLowerCase();

  return (
    workbook.worksheets.find(
      (sheet) => sheet.name.trim().toLowerCase() === target,
    ) ?? null
  );
}

export function requireSheet(workbook: Workbook, sheetName: string): Worksheet {
  const sheet = findSheet(workbook, sheetName);

  if (!sheet) {
    throw new ImportFormatError(
      `The workbook has no "${sheetName}" sheet. Download a fresh template, enter your data there, and upload that file.`,
    );
  }

  return sheet;
}

export type ParsedRow = {
  rowNumber: number;
  issues: ImportIssue[];
  text: (
    header: string,
    options?: { required?: boolean; maxLength?: number },
  ) => string | null;
  number: (
    header: string,
    options?: { required?: boolean },
  ) => number | null;
  decimal: (header: string, options?: { required?: boolean }) => string | null;
};

type ColumnMap = {
  /** Canonical header text, in the order the headers appear. */
  order: string[];
  byNormalized: Map<string, { header: string; column: number }>;
};

function buildColumnMap(sheet: Worksheet): ColumnMap {
  const headerRow = sheet.getRow(1);
  const order: string[] = [];
  const byNormalized = new Map<string, { header: string; column: number }>();

  headerRow.eachCell({ includeEmpty: false }, (cell, columnNumber) => {
    const read = readCell(cell);

    if (read.kind !== "text" && read.kind !== "number") {
      return;
    }

    const header = read.kind === "text" ? read.value : String(read.value);
    const key = header.toLowerCase();

    if (byNormalized.has(key)) {
      return;
    }

    order.push(header);
    byNormalized.set(key, { header, column: columnNumber });
  });

  return { order, byNormalized };
}

/**
 * A worksheet addressed by its header row.
 *
 * Matching on header text rather than fixed column letters means an
 * administrator may reorder columns without breaking an import.
 */
export class SheetTable {
  readonly name: string;
  readonly columns: ColumnMap;

  private constructor(
    private readonly sheet: Worksheet,
    columns: ColumnMap,
  ) {
    this.name = sheet.name;
    this.columns = columns;
  }

  static from(workbook: Workbook, sheetName: string): SheetTable {
    const sheet = requireSheet(workbook, sheetName);

    return new SheetTable(sheet, buildColumnMap(sheet));
  }

  headerTexts(): string[] {
    return [...this.columns.order];
  }

  hasHeader(header: string): boolean {
    return this.columns.byNormalized.has(header.trim().toLowerCase());
  }

  requireHeaders(headers: string[]): void {
    const missing = headers.filter((header) => !this.hasHeader(header));

    if (missing.length > 0) {
      throw new ImportFormatError(
        `The "${this.name}" sheet is missing the column${
          missing.length === 1 ? "" : "s"
        } ${missing.map((header) => `"${header}"`).join(", ")}. Download a fresh template and copy your data into it.`,
      );
    }
  }

  get lastRowNumber(): number {
    return this.sheet.rowCount;
  }

  /**
   * Visits every row below the header that has at least one value. Rows are
   * capped so a pathological file cannot exhaust the request.
   */
  eachRow(visit: (row: ParsedRow) => void): void {
    let dataRows = 0;

    for (let rowNumber = 2; rowNumber <= this.sheet.rowCount; rowNumber += 1) {
      const cells = new Map<string, CellRead>();
      let hasValue = false;

      for (const [key, entry] of this.columns.byNormalized) {
        const read = readCell(this.sheet.getCell(rowNumber, entry.column));

        if (read.kind !== "empty") {
          hasValue = true;
        }

        cells.set(key, read);
      }

      if (!hasValue) {
        continue;
      }

      dataRows += 1;

      if (dataRows > UPLOAD_LIMITS.maxImportRows) {
        throw new ImportFormatError(
          `The "${this.name}" sheet has more than ${UPLOAD_LIMITS.maxImportRows} filled rows. Split the import into smaller files.`,
        );
      }

      visit(this.buildRow(rowNumber, cells));
    }
  }

  private buildRow(
    rowNumber: number,
    cells: Map<string, CellRead>,
  ): ParsedRow {
    const sheetName = this.name;
    const issues: ImportIssue[] = [];

    const lookup = (header: string): CellRead => {
      const entry = this.columns.byNormalized.get(header.trim().toLowerCase());

      if (!entry) {
        return { kind: "empty" };
      }

      return cells.get(header.trim().toLowerCase()) ?? { kind: "empty" };
    };

    const flagProblem = (
      header: string,
      reason: string,
      shown: string | null,
    ) => {
      issues.push({
        sheet: sheetName,
        row: rowNumber,
        field: header,
        value: shown,
        reason,
      });
    };

    return {
      rowNumber,
      issues,
      text: (header, options) => {
        const read = lookup(header);

        if (read.kind === "empty") {
          if (options?.required) {
            flagProblem(header, "This column is required.", null);
          }

          return null;
        }

        if (read.kind === "formula") {
          flagProblem(
            header,
            "This cell contains a formula. Formulas are never evaluated — replace it with the value you want imported.",
            null,
          );

          return null;
        }

        if (read.kind === "error") {
          flagProblem(
            header,
            `This cell shows a spreadsheet error (${read.value}). Correct it in Excel first.`,
            read.value,
          );

          return null;
        }

        const text =
          read.kind === "text" ? read.value : String(read.value);

        if (options?.maxLength && text.length > options.maxLength) {
          flagProblem(
            header,
            `This value is longer than ${options.maxLength} characters.`,
            text.slice(0, 40),
          );

          return null;
        }

        return text;
      },
      decimal: (header, options) => {
        const read = lookup(header);
        if (read.kind === "empty") {
          if (options?.required) flagProblem(header, "This column is required.", null);
          return null;
        }
        if (read.kind === "formula" || read.kind === "error") {
          flagProblem(header, read.kind === "formula" ? "Formulas are never evaluated; replace this cell with a value." : "Correct the spreadsheet error first.", null);
          return null;
        }
        const parsed = read.kind === "number" ? String(read.value) : parseDecimalText(read.value);
        if (parsed === null) { flagProblem(header, "Enter a plain decimal number.", null); return null; }
        try { return storedBscValue(parsed, header).toString(); }
        catch (error) { flagProblem(header, error instanceof Error ? error.message : "Invalid decimal value.", parsed); return null; }
      },
      number: (header, options) => {
        const read = lookup(header);

        if (read.kind === "empty") {
          if (options?.required) {
            flagProblem(header, "This column is required.", null);
          }

          return null;
        }

        if (read.kind === "formula") {
          flagProblem(
            header,
            "This cell contains a formula. Formulas are never evaluated — replace it with the number you want imported.",
            null,
          );

          return null;
        }

        if (read.kind === "error") {
          flagProblem(
            header,
            `This cell shows a spreadsheet error (${read.value}). Correct it in Excel first.`,
            read.value,
          );

          return null;
        }

        if (read.kind === "number") {
          return read.value;
        }

        const parsed = parseNumberText(read.value);

        if (parsed === null) {
          flagProblem(
            header,
            "This is not a plain number. Enter digits only, for example 1234.5 — no thousands separators, currency symbols or text.",
            read.value.slice(0, 40),
          );

          return null;
        }

        return parsed;
      },
    };
  }
}

/* -------------------------------------------------------------------------- */
/* MONTH COLUMNS                                                              */
/* -------------------------------------------------------------------------- */

/**
 * Reads a month column header back into a fiscal month index.
 *
 * Generated templates write `FY2027-M1 · July 2026`. The fiscal year part is
 * optional so a hand-edited header such as `M1` still works, but when it is
 * present the caller can tell that the workbook was built for another year.
 */
export function parseMonthColumnHeader(
  header: string,
): { fiscalYear: number | null; monthIndex: number } | null {
  const text = header.trim();

  const withYear = /^FY(\d{4})\s*-\s*M(\d{1,2})\b/i.exec(text);

  if (withYear) {
    const monthNumber = Number(withYear[2]);

    if (monthNumber < 1 || monthNumber > 12) {
      return null;
    }

    return { fiscalYear: Number(withYear[1]), monthIndex: monthNumber - 1 };
  }

  const loose = /^M(\d{1,2})\b/i.exec(text);

  if (loose) {
    const monthNumber = Number(loose[1]);

    if (monthNumber < 1 || monthNumber > 12) {
      return null;
    }

    return { fiscalYear: null, monthIndex: monthNumber - 1 };
  }

  return null;
}

/* -------------------------------------------------------------------------- */
/* CONTEXT                                                                    */
/* -------------------------------------------------------------------------- */

export type WorkbookContext = {
  department: string | null;
  fiscalYear: number | null;
  scorecardId: string | null;
};

/**
 * Reads the hidden context block a generated template carries. It is compared
 * against the target selected in the application so a workbook exported for one
 * scorecard can never be applied to another by mistake.
 */
export function readWorkbookContext(workbook: Workbook): WorkbookContext | null {
  const sheet = findSheet(workbook, TEMPLATE_SHEETS.context);

  if (!sheet) {
    return null;
  }

  const entries = new Map<string, string>();

  for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber += 1) {
    const label = readCell(sheet.getCell(rowNumber, 1));
    const value = readCell(sheet.getCell(rowNumber, 2));

    if (label.kind !== "text") {
      continue;
    }

    entries.set(
      label.value.toLowerCase(),
      value.kind === "text"
        ? value.value
        : value.kind === "number"
          ? String(value.value)
          : "",
    );
  }

  const fiscalYearText = entries.get(CONTEXT_KEYS.fiscalYear.toLowerCase()) ?? "";
  const fiscalYearMatch = /(\d{4})/.exec(fiscalYearText);

  return {
    department: entries.get(CONTEXT_KEYS.department.toLowerCase()) ?? null,
    fiscalYear: fiscalYearMatch ? Number(fiscalYearMatch[1]) : null,
    scorecardId: entries.get(CONTEXT_KEYS.scorecardId.toLowerCase()) ?? null,
  };
}
