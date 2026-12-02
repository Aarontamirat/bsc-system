import { getScorecardActor } from "@/lib/scorecard-actor";
import { ScorecardServiceError } from "@/lib/services/scorecard-errors";
import { buildTemplate } from "@/lib/services/excel-import.service";
import { isImportKind } from "@/lib/excel/types";

/**
 * Template download.
 *
 * Runs on the Node runtime because the workbook builders use ExcelJS, and it
 * authorizes with the same actor resolution every page uses — a normal user
 * gets a 403 rather than a workbook.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const XLSX_CONTENT_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function errorResponse(error: unknown): Response {
  if (error instanceof ScorecardServiceError) {
    const status =
      error.code === "UNAUTHORIZED"
        ? 401
        : error.code === "FORBIDDEN"
          ? 403
          : error.code === "NOT_FOUND"
            ? 404
            : 400;

    return new Response(error.message, { status });
  }

  console.error("Template generation failed", error);

  return new Response(
    "The template could not be generated. Try again, and contact an administrator if it keeps failing.",
    { status: 500 },
  );
}

export async function GET(request: Request): Promise<Response> {
  try {
    const actor = await getScorecardActor();
    const params = new URL(request.url).searchParams;
    const kind = params.get("kind");

    if (!isImportKind(kind)) {
      return new Response("Select which template you want to download.", {
        status: 400,
      });
    }

    const fiscalYear = Number(params.get("fiscalYear") ?? "");

    const { fileName, bytes } = await buildTemplate(actor, {
      kind,
      departmentId: params.get("departmentId") ?? "",
      fiscalYear: Number.isFinite(fiscalYear) ? fiscalYear : 0,
      scorecardId: params.get("scorecardId") ?? "",
    });

    return new Response(bytes, {
      status: 200,
      headers: {
        "Content-Type": XLSX_CONTENT_TYPE,
        // The generated name is a slug, so no user text reaches the header.
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
