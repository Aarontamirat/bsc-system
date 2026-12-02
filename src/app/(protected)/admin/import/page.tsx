import { ExcelImportWorkspace } from "@/components/admin/excel-import-workspace";
import { PageHeader } from "@/components/page-header";
import { getScorecardActorOrRedirect } from "@/lib/scorecard-actor";
import { getImportOptions } from "@/lib/services/excel-import.service";

export const dynamic = "force-dynamic";

/**
 * Administrator Excel workspace.
 *
 * The page only decides *whether* to render. Every permission decision that
 * matters (which departments may be written, which scorecards may be touched,
 * whether a structure may be replaced) is made again inside the service on every
 * request, so hiding this page is never what protects the data.
 */
export default async function AdminImportPage() {
  const actor = await getScorecardActorOrRedirect();

  const options = await getImportOptions(actor);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Administration"
        title="Excel templates and import"
        description="Download a workbook for a scorecard structure, its monthly plans or its monthly actuals, fill it in, and load it back. Every import is checked row by row before anything is written, and structure imports never delete plans or actuals that already exist."
      />

      <ExcelImportWorkspace options={options} />
    </div>
  );
}
