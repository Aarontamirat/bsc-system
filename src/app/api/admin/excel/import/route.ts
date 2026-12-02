import { revalidatePath } from "next/cache";

import { getScorecardActor } from "@/lib/scorecard-actor";
import { ScorecardServiceError } from "@/lib/services/scorecard-errors";
import {
  commitImport,
  previewImport,
  type ImportRequest,
} from "@/lib/services/excel-import.service";
import { isImportKind } from "@/lib/excel/types";

/**
 * Excel import endpoint.
 *
 * A route handler rather than a server action keeps the whole upload contract
 * in one place: the file, the target and the confirmation flag arrive
 * together, the response is plain JSON the page can render, and nothing about
 * the import is inferred from client state.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function text(formData: FormData, key: string): string {
  const raw = formData.get(key);

  return typeof raw === "string" ? raw : "";
}

function failure(message: string, status: number): Response {
  return Response.json({ ok: false, message }, { status });
}

function errorResponse(error: unknown): Response {
  if (error instanceof ScorecardServiceError) {
    const status =
      error.code === "UNAUTHORIZED"
        ? 401
        : error.code === "FORBIDDEN"
          ? 403
          : error.code === "NOT_FOUND"
            ? 404
            : error.code === "CONFLICT"
              ? 409
              : 400;

    return failure(error.message, status);
  }

  // Internal details never reach the browser.
  console.error("Excel import failed", error);

  return failure(
    "The import could not be completed. Nothing was written. Try again, and contact an administrator if it keeps failing.",
    500,
  );
}

async function readRequest(formData: FormData): Promise<ImportRequest> {
  const kind = formData.get("kind");

  if (!isImportKind(kind)) {
    throw new ScorecardServiceError(
      "Select which kind of data you are importing.",
      "VALIDATION_ERROR",
    );
  }

  const file = formData.get("file");

  if (!(file instanceof File) || file.size === 0) {
    throw new ScorecardServiceError(
      "Choose an .xlsx workbook to upload.",
      "VALIDATION_ERROR",
    );
  }

  const fiscalYear = Number(text(formData, "fiscalYear"));

  return {
    kind,
    file: { name: file.name, bytes: await file.arrayBuffer() },
    departmentId: text(formData, "departmentId"),
    fiscalYear: Number.isFinite(fiscalYear) ? fiscalYear : 0,
    scorecardId: text(formData, "scorecardId"),
    overwrite: text(formData, "overwrite") === "true",
    validateAfterImport: text(formData, "validateAfterImport") === "true",
  };
}

async function handle(request: Request, mode: "preview" | "commit") {
  const actor = await getScorecardActor();
  const formData = await request.formData();
  const importRequest = await readRequest(formData);

  if (mode === "preview") {
    return Response.json({
      ok: true,
      mode,
      preview: await previewImport(actor, importRequest),
    });
  }

  const outcome = await commitImport(actor, importRequest);

  revalidatePath("/admin/import");
  revalidatePath("/admin/departments");
  revalidatePath("/scorecards");
  revalidatePath("/data-entry");
  if (outcome.target.scorecardId) revalidatePath(`/scorecards/${outcome.target.scorecardId}`);
  revalidatePath("/dashboard");
  revalidatePath("/reports");

  return Response.json({ ok: true, mode, outcome });
}

export async function POST(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url);

    return await handle(
      request,
      url.searchParams.get("mode") === "commit" ? "commit" : "preview",
    );
  } catch (error) {
    return errorResponse(error);
  }
}
