"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Printer,
} from "lucide-react";
import {
  REPORT_COLUMNS,
  reportColumnLabel,
  type ReportColumnKey,
} from "@/lib/report-columns";
import {
  escapeCsvField,
  formatReportNumber,
  reportCellRaw,
  reportCellText,
  reportMonthlyCellRaw,
  reportMonthlyCellText,
  reportStatusStyle,
} from "@/lib/report-cells";
import {
  PERFORMANCE_WEIGHT_REPORT_DESCRIPTION,
  PERFORMANCE_WEIGHT_REPORT_TITLE,
  formatPerformanceWeight,
  formatPerformanceWeightScore,
  isPerformanceWeightPreview,
  performanceWeightNotes,
} from "@/lib/performance-weight-report";
import type { PerformanceWeightPeriod } from "@/lib/performance-weight-allocation";
import { TARGET_METRIC_DEFINITIONS } from "@/lib/target-metric";
import { reviewStatusLabel } from "@/lib/review";
import type {
  ConsolidatedReportDto,
  PerformanceWeightAllocationRow,
  ReportDepartmentGroup,
  ReportMonth,
  ReportRow,
} from "@/lib/report-types";

type Props = {
  report: ConsolidatedReportDto;
  multiDepartment: boolean;
};

const PDF_MARGIN = 10;
const PDF_FOOTER_HEIGHT = 10;

/** Width in millimetres for each report column, before scaling to the page. */
const COLUMN_WIDTHS: Record<ReportColumnKey, number> = {
  period: 20,
  department: 30,
  perspective: 30,
  objective: 34,
  activity: 48,
  unit: 14,
  direction: 22,
  targetMetricMode: 28,
  weight: 14,
  baseline: 16,
  plan: 16,
  actual: 16,
  achievement: 20,
  weightedScore: 18,
  status: 18,
  responsibleUnits: 36,
};

function allocationNotes(
  row: PerformanceWeightAllocationRow,
  months: ReportMonth[],
): string {
  return performanceWeightNotes(row, months).map(({ issue, periods }) =>
    periods.length ? `${periods.join(", ")} — ${issue}` : issue,
  ).join(" ");
}

function allocationPeriodText(period: PerformanceWeightPeriod | undefined) {
  const weight = period?.allocatedWeight ?? null;
  const score = period?.score ?? null;
  return [
    weight === null && period?.knownAllocatedWeight != null
      ? `Known ${formatPerformanceWeight(period.knownAllocatedWeight)}`
      : formatPerformanceWeight(weight),
    score === null && period?.knownScore != null
      ? `Known ${formatPerformanceWeightScore(period.knownScore)}`
      : formatPerformanceWeightScore(score),
  ];
}

function allocationPeriodHeaders(prefix: string) {
  return [
    `${prefix} weight (%)`,
    `${prefix} known weight subtotal (%)`,
    `${prefix} achievement (%)`,
    `${prefix} score (pts)`,
    `${prefix} known score subtotal (pts)`,
  ];
}

function allocationPeriodValues(period: PerformanceWeightPeriod | undefined) {
  return [
    period?.allocatedWeight,
    period?.allocatedWeight == null ? period?.knownAllocatedWeight : null,
    period?.achievement,
    period?.score,
    period?.score == null ? period?.knownScore : null,
  ];
}

export function ReportExportButtons({ report, multiDepartment }: Props) {
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isExportingCsv, setIsExportingCsv] = useState(false);

  const {
    columns,
    months,
    showMonthlyBreakdown,
    periodIdentifier,
    options,
    performanceWeightAllocations,
  } = report;

  const groupRows = (group: ReportDepartmentGroup) =>
    group.perspectiveGroups.flatMap((perspective) =>
      perspective.objectives.flatMap((objective) =>
        objective.rows.map((row) => ({ perspective, objective, row })),
      ),
    );

  const allRows = () => report.groups.flatMap((group) => groupRows(group));

  const formatDateTime = (date = new Date()) =>
    new Intl.DateTimeFormat("en-US", {
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);

  const sanitizeFilename = (value: string) =>
    value
      .trim()
      .replace(/[^a-z0-9]+/gi, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 80) || "Scorecard";

  /**
   * RFC 4180-compatible CSV escaping plus protection against CSV formula
   * injection when the exported file is opened in spreadsheet software.
   */
  /**
   * RFC 4180-compatible CSV escaping plus protection against CSV formula
   * injection when the exported file is opened in spreadsheet software.
   */
  const escapeCsv = escapeCsvField;

  const cellValue = (row: ReportRow, column: ReportColumnKey) =>
    reportCellRaw(row, column, periodIdentifier);

  const displayCell = (row: ReportRow, column: ReportColumnKey) =>
    reportCellText(row, column, periodIdentifier);

  const getStatusStyle = reportStatusStyle;

  const reportTitle = multiDepartment
    ? "CONSOLIDATED DEPARTMENT PERFORMANCE REPORT"
    : "SCORECARD PERFORMANCE REPORT";

  const scorecardLabel = multiDepartment
    ? `${report.groups.length} departments`
    : (report.groups[0]?.scorecardLabel ?? "No scorecard");

  // ---------------------------------------------------------------------------
  // CSV EXPORT
  // ---------------------------------------------------------------------------
  const handleExportCSV = () => {
    try {
      setIsExportingCsv(true);

      const generatedAt = new Date();
      const csvLines: string[] = [];

      csvLines.push([reportTitle].map(escapeCsv).join(","));
      csvLines.push(["Scorecard", scorecardLabel].map(escapeCsv).join(","));
      csvLines.push(
        ["Reporting Period", report.range.label].map(escapeCsv).join(","),
      );
      csvLines.push(
        ["Period Identifier", periodIdentifier].map(escapeCsv).join(","),
      );
      csvLines.push(
        ["Overall Score", formatReportNumber(report.overallScore)]
          .map(escapeCsv)
          .join(","),
      );
      csvLines.push(
        ["Detail Level", options.level].map(escapeCsv).join(","),
      );
      // The workflow state travels with the file: an exported draft, a pending
      // submission and an approved plan must never look alike once the file has
      // left the application.
      report.groups.forEach((group) => {
        csvLines.push(
          [
            "Review Status",
            `${group.scorecardLabel}: structure ${reviewStatusLabel(
              group.status,
            )}, plans ${reviewStatusLabel(group.planStatus)}${
              group.validated ? "" : ", not validated"
            }`,
          ]
            .map(escapeCsv)
            .join(","),
        );
      });
      csvLines.push(
        [
          "Filters Applied",
          report.optionNotices.length > 0
            ? report.optionNotices.join(" ")
            : "None",
        ]
          .map(escapeCsv)
          .join(","),
      );
      csvLines.push(
        [
          "Rows Shown",
          `${report.visibleRowCount} of ${report.totalCounts.activities} activities, ${report.totalCounts.objectives} objectives, ${report.totalCounts.perspectives} perspectives`,
        ]
          .map(escapeCsv)
          .join(","),
      );
      csvLines.push(
        ["Generated On", formatDateTime(generatedAt)].map(escapeCsv).join(","),
      );
      csvLines.push("");

      const headers = columns.map((column) => reportColumnLabel(column));

      if (showMonthlyBreakdown) {
        months.forEach((month) => {
          headers.push(`${month.identifier} Plan`, `${month.identifier} Actual`);
        });
      }

      csvLines.push(headers.map(escapeCsv).join(","));

      allRows().forEach(({ row }) => {
        const rowData: (string | number | null)[] = columns.map((column) =>
          cellValue(row, column),
        );

        if (showMonthlyBreakdown) {
          months.forEach((month) => {
            // An unplanned month is left blank rather than written as a zero,
            // because a zero plan and no plan are different things.
            rowData.push(reportMonthlyCellRaw(row, month.index, "plan"));

            // A month with no stored actual is left blank rather than written
            // as a zero, which would be indistinguishable from a saved zero.
            rowData.push(reportMonthlyCellRaw(row, month.index, "actual"));
          });
        }

        csvLines.push(rowData.map(escapeCsv).join(","));
      });

      if (performanceWeightAllocations.length > 0) {
        const asOf = `As of ${months.at(-1)?.identifier}`;
        const selectedRange = `Selected range ${periodIdentifier}`;
        const allocationHeaders = [
          "Department",
          "Level",
          "Scorecard item",
          "Perspective",
          "Objective",
          "Activity",
          "Allocation basis",
          "Structure status",
          "Plan status",
          "Target metric method",
          "Unit",
          "Annual target",
          "Assigned weight within parent (%)",
          "Annual scorecard share (%)",
          `${selectedRange} target`,
          `${selectedRange} actual`,
          ...allocationPeriodHeaders(selectedRange),
          `${asOf} target`,
          `${asOf} actual`,
          ...allocationPeriodHeaders(asOf),
          ...months.flatMap((month) => allocationPeriodHeaders(month.identifier)),
          "Allocation notes",
        ];

        csvLines.push(
          "",
          escapeCsv(PERFORMANCE_WEIGHT_REPORT_TITLE),
          escapeCsv(PERFORMANCE_WEIGHT_REPORT_DESCRIPTION),
          allocationHeaders.map(escapeCsv).join(","),
        );

        for (const row of performanceWeightAllocations) {
          const { allocation } = row;
          const activityAllocation = row.kind === "activity" ? allocation : null;
          const values = [
            row.departmentName,
            row.kind,
            row.name,
            row.perspectiveName,
            row.objectiveName,
            row.kind === "activity" ? row.name : null,
            isPerformanceWeightPreview(row) ? "Plan preview" : "Approved plan",
            reviewStatusLabel(row.structureStatus),
            reviewStatusLabel(row.planStatus),
            row.targetMetricMode,
            row.unit,
            row.annualTarget,
            row.assignedWeight,
            row.annualWeight,
            activityAllocation?.range.target,
            activityAllocation?.range.actual,
            ...allocationPeriodValues(allocation?.range),
            activityAllocation?.asOf.target,
            activityAllocation?.asOf.actual,
            ...allocationPeriodValues(allocation?.asOf),
            ...months.flatMap((_, index) => allocationPeriodValues(allocation?.monthly[index])),
            allocationNotes(row, months),
          ];
          csvLines.push(values.map(escapeCsv).join(","));
        }
      }

      // CRLF is intentional: it is the most interoperable line ending for
      // spreadsheet applications on Windows and enterprise environments.
      const csv = "﻿" + csvLines.join("\r\n") + "\r\n";
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");

      link.href = url;
      link.download = `Scorecard_Report_${sanitizeFilename(
        scorecardLabel,
      )}_${periodIdentifier}_${new Date().toISOString().slice(0, 10)}.csv`;
      link.style.display = "none";

      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error("CSV export failed:", error);
    } finally {
      setIsExportingCsv(false);
    }
  };

  // ---------------------------------------------------------------------------
  // PDF EXPORT
  // ---------------------------------------------------------------------------
  const handleExportPDF = async () => {
    setIsExportingPdf(true);

    try {
      const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
        import("jspdf"),
        import("jspdf-autotable"),
      ]);

      const monthColumnCount = showMonthlyBreakdown ? months.length * 2 : 0;
      const totalColumns = columns.length + monthColumnCount;

      // A4 landscape is comfortable for the column sets people actually print.
      // A3 landscape is used only when the table would otherwise be squeezed
      // into unreadable columns, so a wide report stays legible instead of
      // silently shrinking below the readable limit.
      const pdfFormat = totalColumns > 12 ? "a3" : "a4";

      const doc = new jsPDF({
        orientation: "landscape",
        unit: "mm",
        format: pdfFormat,
        compress: true,
      });

      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const contentWidth = pageWidth - PDF_MARGIN * 2;

      const generatedAt = new Date();

      const navy: [number, number, number] = [15, 23, 42];
      const slate800: [number, number, number] = [30, 41, 59];
      const slate700: [number, number, number] = [51, 65, 85];
      const slate500: [number, number, number] = [100, 116, 139];
      const slate200: [number, number, number] = [226, 232, 240];
      const slate100: [number, number, number] = [241, 245, 249];
      const slate50: [number, number, number] = [248, 250, 252];
      const white: [number, number, number] = [255, 255, 255];

      const drawPageChrome = (pageNumber: number, totalPages: number) => {
        doc.setFillColor(...navy);
        doc.rect(0, 0, pageWidth, 2.5, "F");

        doc.setDrawColor(...slate200);
        doc.setLineWidth(0.25);
        doc.line(
          PDF_MARGIN,
          pageHeight - PDF_FOOTER_HEIGHT,
          pageWidth - PDF_MARGIN,
          pageHeight - PDF_FOOTER_HEIGHT,
        );

        doc.setFont("helvetica", "normal");
        doc.setFontSize(7);
        doc.setTextColor(...slate500);

        doc.text(
          "Confidential • Internal Corporate Performance Report",
          PDF_MARGIN,
          pageHeight - 4.5,
        );

        doc.text(
          `Page ${pageNumber} of ${totalPages}`,
          pageWidth - PDF_MARGIN,
          pageHeight - 4.5,
          { align: "right" },
        );
      };

      // A printed report has to state how it was narrowed, otherwise a reader
      // cannot tell a short scorecard from a filtered one.
      const noticeLine =
        report.optionNotices.length > 0
          ? `Options in force:  ${report.optionNotices.join("  •  ")}`
          : null;

      const noticeLines = noticeLine
        ? (doc.splitTextToSize(noticeLine, contentWidth) as string[]).slice(0, 2)
        : [];

      // The table starts below the header card, plus any notice line, so a
      // repeated header on a later page never overlaps the rows.
      const tableStartY = 42 + noticeLines.length * 3.4;

      const drawHeader = () => {
        doc.setTextColor(...navy);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(14);
        doc.text(reportTitle, PDF_MARGIN, 13);

        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.5);
        doc.setTextColor(...slate500);
        doc.text(
          `Generated ${formatDateTime(generatedAt)}`,
          pageWidth - PDF_MARGIN,
          12.5,
          { align: "right" },
        );

        const cardY = 18;
        const cardH = 19;

        doc.setFillColor(...slate50);
        doc.setDrawColor(...slate200);
        doc.roundedRect(PDF_MARGIN, cardY, contentWidth, cardH, 2, 2, "FD");

        const cardColumns = [
          { label: "Scope", value: scorecardLabel },
          { label: "Reporting Period", value: report.range.label },
          { label: "Period ID", value: periodIdentifier },
          {
            label: "Overall Score",
            value: report.overallScore === null ? "—" : formatReportNumber(report.overallScore),
          },
        ];

        const cardColumnWidth = contentWidth / cardColumns.length;

        cardColumns.forEach((item, index) => {
          const x = PDF_MARGIN + index * cardColumnWidth + 5;

          doc.setFont("helvetica", "bold");
          doc.setFontSize(6.5);
          doc.setTextColor(...slate500);
          doc.text(item.label.toUpperCase(), x, cardY + 6.5);

          doc.setFont("helvetica", "bold");
          doc.setFontSize(8.5);
          doc.setTextColor(...navy);

          const lines = doc.splitTextToSize(
            item.value || "—",
            cardColumnWidth - 10,
          );
          doc.text(lines.slice(0, 2), x, cardY + 12.5);
        });

        if (noticeLines.length > 0) {
          doc.setFont("helvetica", "normal");
          doc.setFontSize(6.4);
          doc.setTextColor(...slate500);
          doc.text(noticeLines, PDF_MARGIN, cardY + cardH + 3.8);
        }
      };

      const tableHead = [
        [
          ...columns.map((column) => reportColumnLabel(column)),
          ...(showMonthlyBreakdown
            ? months.flatMap((month) => [
                `${month.shortName}\nPlan`,
                `${month.shortName}\nActual`,
              ])
            : []),
        ],
      ];

      const tableBody: unknown[] = [];

      report.groups.forEach((group) => {
        tableBody.push([
          {
            content: `${group.scorecardLabel}${
              group.score === null
                ? "  •  no consolidated score"
                : `  •  score ${formatReportNumber(group.score)}`
            }  •  STRUCTURE ${reviewStatusLabel(
              group.status,
            ).toUpperCase()}  •  PLANS ${reviewStatusLabel(
              group.planStatus,
            ).toUpperCase()}${group.validated ? "" : "  •  NOT VALIDATED"}`,
            colSpan: totalColumns,
            styles: {
              fillColor: slate800,
              textColor: white,
              fontStyle: "bold",
              fontSize: 7.5,
              cellPadding: { top: 2, right: 3, bottom: 2, left: 3 },
              halign: "left",
              valign: "middle",
            },
          },
        ]);

        group.perspectiveGroups.forEach((perspective) => {
          if (options.showSections) {
            tableBody.push([
              {
                content: `PERSPECTIVE  •  ${perspective.name.toUpperCase()}  •  WEIGHT ${formatReportNumber(
                  perspective.weight,
                )}%${
                  perspective.achievementPercent === null
                    ? ""
                    : `  •  ACHIEVEMENT ${formatReportNumber(
                        perspective.achievementPercent,
                      )}%`
                }`,
                colSpan: totalColumns,
                styles: {
                  fillColor: slate100,
                  textColor: slate700,
                  fontStyle: "bold",
                  fontSize: 7,
                  cellPadding: { top: 1.8, right: 3, bottom: 1.8, left: 3 },
                  halign: "left",
                  valign: "middle",
                },
              },
            ]);
          }

          perspective.objectives.forEach((objective) => {
            if (options.showSections) {
              tableBody.push([
                {
                  content: `OBJECTIVE  •  ${objective.name}  •  WEIGHT ${formatReportNumber(
                    objective.weight,
                  )}%`,
                  colSpan: totalColumns,
                  styles: {
                    fillColor: slate50,
                    textColor: slate500,
                    fontStyle: "italic",
                    fontSize: 6.8,
                    cellPadding: { top: 1.5, right: 3, bottom: 1.5, left: 8 },
                    halign: "left",
                    valign: "middle",
                  },
                },
              ]);
            }

            objective.rows.forEach((row) => {
              const cells: string[] = columns.map((column) =>
                displayCell(row, column),
              );

              if (showMonthlyBreakdown) {
                months.forEach((month) => {
                  // An unplanned month is blank, not a zero plan — the two mean
                  // different things and only one of them scores.
                  cells.push(
                    reportMonthlyCellText(row, month.index, "plan"),
                    reportMonthlyCellText(row, month.index, "actual"),
                  );
                });
              }

              tableBody.push(cells);
            });
          });
        });
      });

      const monthWidth = totalColumns > 12 ? 10 : 12;

      const fixedWidth =
        columns.reduce((total, column) => total + COLUMN_WIDTHS[column], 0) +
        monthColumnCount * monthWidth;

      const widthScale = fixedWidth > contentWidth ? contentWidth / fixedWidth : 1;

      const scaled = (width: number) => Number((width * widthScale).toFixed(2));

      const columnStyles: Record<number, Record<string, unknown>> = {};

      columns.forEach((column, index) => {
        const definition = REPORT_COLUMNS[column];

        columnStyles[index] = {
          cellWidth: scaled(COLUMN_WIDTHS[column]),
          halign:
            definition.align === "right"
              ? "right"
              : definition.align === "center"
                ? "center"
                : "left",
          fontStyle:
            column === "weightedScore" || column === "plan" || column === "actual"
              ? "bold"
              : "normal",
        };
      });

      for (let offset = 0; offset < monthColumnCount; offset += 1) {
        columnStyles[columns.length + offset] = {
          cellWidth: scaled(monthWidth),
          halign: "right",
        };
      }

      const statusColumnIndex = columns.indexOf("status");

      autoTable(doc, {
        startY: tableStartY,
        margin: {
          top: tableStartY,
          right: PDF_MARGIN,
          bottom: PDF_FOOTER_HEIGHT + 2,
          left: PDF_MARGIN,
        },
        head: tableHead,
        body: tableBody as never,
        theme: "grid",
        tableWidth: "wrap",
        styles: {
          font: "helvetica",
          fontSize: totalColumns > 12 ? 6.2 : 6.8,
          cellPadding: { top: 1.4, right: 1.4, bottom: 1.4, left: 1.4 },
          lineColor: slate200,
          lineWidth: 0.25,
          textColor: slate700,
          valign: "middle",
          overflow: "linebreak",
        },
        headStyles: {
          fillColor: navy,
          textColor: white,
          fontStyle: "bold",
          fontSize: totalColumns > 12 ? 6.2 : 6.8,
          halign: "center",
          valign: "middle",
          cellPadding: { top: 2, right: 1, bottom: 2, left: 1 },
        },
        alternateRowStyles: { fillColor: [252, 253, 255] },
        columnStyles,
        didParseCell: (data) => {
          if (
            data.section === "body" &&
            statusColumnIndex >= 0 &&
            data.column.index === statusColumnIndex &&
            typeof data.cell.raw === "string"
          ) {
            const style = getStatusStyle(data.cell.raw);

            data.cell.styles.fillColor = style.fillColor;
            data.cell.styles.textColor = style.textColor;
            data.cell.styles.halign = "center";
          }
        },
        didDrawPage: drawHeader,
      });

      if (performanceWeightAllocations.length > 0) {
        const description = `${PERFORMANCE_WEIGHT_REPORT_DESCRIPTION} Each period shows weight and score. Known values are subtotals. The selected range and as-of period also show the percentage of allocated weight earned.`;
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8);
        const descriptionLines = doc.splitTextToSize(description, contentWidth);
        const allocationStartY = 25 + descriptionLines.length * 3.6;
        const lastMonth = months.at(-1);
        const allocationHeaders = [
          "Scorecard item",
          "Annual\nscorecard share",
          "Selected\nrange",
          `As of\n${lastMonth?.longName}`,
          ...months.map((month) => month.shortName),
        ];
        const allocationBody = performanceWeightAllocations.flatMap((row) => {
          const { allocation } = row;
          const kind = row.kind.charAt(0).toUpperCase() + row.kind.slice(1);
          const itemContext = [
            kind,
            row.kind === "scorecard" ? row.departmentName : null,
            row.kind === "objective" ? row.perspectiveName : row.objectiveName,
            row.targetMetricMode
              ? TARGET_METRIC_DEFINITIONS[row.targetMetricMode].label
              : null,
          ].filter(Boolean).join(" · ");
          const annualWeights = [
            formatPerformanceWeight(row.annualWeight),
            row.assignedWeight === null
              ? null
              : `${formatPerformanceWeight(row.assignedWeight)} assigned`,
          ].filter(Boolean).join("\n");
          const planContext = row.kind === "scorecard"
            ? [
                isPerformanceWeightPreview(row) ? "Plan preview" : null,
                `Structure ${reviewStatusLabel(row.structureStatus)} · Plans ${reviewStatusLabel(row.planStatus)}`,
              ].filter(Boolean).join("\n")
            : null;
          const itemCells = [
            [row.name, itemContext, planContext].filter(Boolean).join("\n"),
            annualWeights,
            [
              ...allocationPeriodText(allocation?.range),
              formatPerformanceWeight(allocation?.range.achievement ?? null),
            ].join("\n"),
            [
              ...allocationPeriodText(allocation?.asOf),
              formatPerformanceWeight(allocation?.asOf.achievement ?? null),
            ].join("\n"),
            ...months.map((_, index) =>
              allocationPeriodText(allocation?.monthly[index]).join("\n"),
            ),
          ];
          const notes = allocationNotes(row, months);

          return notes
            ? [
                itemCells,
                [{
                  content: notes,
                  colSpan: allocationHeaders.length,
                  styles: { fillColor: slate50, textColor: slate700 },
                }],
              ]
            : [itemCells];
        });

        // Split weight and score onto separate lines to fit a full fiscal year
        // at the same landscape page size as the primary report.
        const itemWidth = months.length > 8 ? 48 : 65;
        const fixedWidths = [itemWidth, 22, 21, 22];
        const availableWidth = contentWidth - fixedWidths.reduce((total, width) => total + width, 0);
        const monthlyWidth = Math.min(25, availableWidth / months.length);
        const allocationColumnStyles = Object.fromEntries(
          allocationHeaders.map((_, index) => [
            index,
            {
              cellWidth: fixedWidths[index] ?? monthlyWidth,
              halign: index === 0 ? "left" as const : "right" as const,
            },
          ]),
        );

        doc.addPage();
        autoTable(doc, {
          margin: {
            top: allocationStartY,
            right: PDF_MARGIN,
            bottom: PDF_FOOTER_HEIGHT + 2,
            left: PDF_MARGIN,
          },
          head: [allocationHeaders],
          body: allocationBody,
          theme: "grid",
          tableWidth: "wrap",
          styles: {
            font: "helvetica",
            fontSize: 7.5,
            cellPadding: 1.3,
            lineColor: slate200,
            lineWidth: 0.25,
            textColor: slate700,
            valign: "top",
          },
          headStyles: {
            fillColor: navy,
            textColor: white,
            halign: "center",
          },
          columnStyles: allocationColumnStyles,
          willDrawPage: () => {
            doc.setFont("helvetica", "bold");
            doc.setFontSize(14);
            doc.setTextColor(...navy);
            doc.text(PERFORMANCE_WEIGHT_REPORT_TITLE, PDF_MARGIN, 13);
            doc.setFont("helvetica", "normal");
            doc.setFontSize(8);
            doc.setTextColor(...slate700);
            doc.text(report.range.label, PDF_MARGIN, 19);
            doc.text(descriptionLines, PDF_MARGIN, 24);
          },
        });
      }

      // A second pass makes the "Page X of Y" footer correct on every page
      // after autoTable has finished generating them all.
      const totalPages = (
        doc as unknown as { internal: { getNumberOfPages(): number } }
      ).internal.getNumberOfPages();

      for (let page = 1; page <= totalPages; page += 1) {
        doc.setPage(page);
        drawPageChrome(page, totalPages);
      }

      doc.save(
        `Scorecard_Report_${sanitizeFilename(scorecardLabel)}_${periodIdentifier}_${new Date()
          .toISOString()
          .slice(0, 10)}.pdf`,
      );
    } catch (error) {
      console.error("PDF export failed:", error);

      // Preserve the existing print fallback if the PDF dependencies are
      // unavailable at runtime.
      window.print();
    } finally {
      setIsExportingPdf(false);
    }
  };

  return (
    <div className="flex items-center gap-2">
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="outline"
              disabled={isExportingPdf || isExportingCsv || report.groups.length === 0}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 shadow-xs hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
              {isExportingPdf || isExportingCsv ? (
                <Loader2 className="h-4 w-4 animate-spin text-slate-500" />
              ) : (
                <Download className="h-4 w-4 text-slate-500" />
              )}
              <span>
                {isExportingPdf
                  ? "Preparing PDF…"
                  : isExportingCsv
                    ? "Preparing CSV…"
                    : "Export data"}
              </span>
            </Button>
          }
        />

        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuItem
            onClick={handleExportCSV}
            disabled={isExportingCsv || isExportingPdf}
            className="cursor-pointer">
            <FileSpreadsheet className="mr-2 h-4 w-4 text-emerald-600" />
            <span>Export as CSV</span>
          </DropdownMenuItem>

          <DropdownMenuItem
            onClick={handleExportPDF}
            disabled={isExportingPdf || isExportingCsv}
            className="cursor-pointer">
            <FileText className="mr-2 h-4 w-4 text-rose-600" />
            <span>Export as PDF</span>
          </DropdownMenuItem>

          <DropdownMenuItem
            onClick={() => window.print()}
            disabled={isExportingPdf || isExportingCsv}
            className="cursor-pointer border-t border-slate-100 dark:border-slate-800">
            <Printer className="mr-2 h-4 w-4 text-slate-500" />
            <span>Print view</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
