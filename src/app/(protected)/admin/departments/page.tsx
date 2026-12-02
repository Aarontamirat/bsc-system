import { PageHeader } from "@/components/page-header";
import { redirect } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  createDepartmentAction,
  deleteDepartmentAction,
  updateDepartmentAction,
} from "@/app/actions/admin";
import { listDepartmentOptions, listDepartments } from "@/lib/services/admin.service";
import { getScorecardActorOrRedirect } from "@/lib/scorecard-actor";
import { isAdministrationDepartmentName } from "@/lib/administration";

export const dynamic = "force-dynamic";

type DepartmentsPageProps = {
  searchParams: Promise<{
    message?: string;
    error?: string;
  }>;
};

export default async function DepartmentsPage({
  searchParams,
}: DepartmentsPageProps) {
  const params = await searchParams;
  const actor = await getScorecardActorOrRedirect();

  if (actor.role !== "ADMIN") {
    redirect("/dashboard");
  }

  const canReshapeHierarchy = actor.canAdministerAllDepartments;

  const [departments, parentOptions] = await Promise.all([
    listDepartments(actor),
    canReshapeHierarchy
      ? listDepartmentOptions(actor)
      : Promise.resolve([] as { id: string; name: string }[]),
  ]);

  // Presentation order: parents above their children, so the page reads like
  // the organization chart the hierarchy describes.
  const byId = new Map(departments.map((item) => [item.id, item]));
  const childrenOf = new Map<string | null, typeof departments>();

  for (const department of departments) {
    const parentKey =
      department.parentId && byId.has(department.parentId)
        ? department.parentId
        : null;

    const siblings = childrenOf.get(parentKey) ?? [];
    siblings.push(department);
    childrenOf.set(parentKey, siblings);
  }

  for (const siblings of childrenOf.values()) {
    siblings.sort((a, b) => a.name.localeCompare(b.name));
  }

  const ordered: { department: (typeof departments)[number]; depth: number }[] =
    [];
  const placed = new Set<string>();

  const visit = (parentKey: string | null, depth: number) => {
    for (const child of childrenOf.get(parentKey) ?? []) {
      if (placed.has(child.id)) {
        continue;
      }

      placed.add(child.id);
      ordered.push({ department: child, depth });
      visit(child.id, depth + 1);
    }
  };

  visit(null, 0);

  for (const department of departments) {
    if (!placed.has(department.id)) {
      ordered.push({ department, depth: 0 });
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Administration"
        title="Departments"
        description={
          canReshapeHierarchy
            ? "Manage organizational departments and their reporting structure. The hierarchy is used for supervision and visibility only — it never consolidates plans, actuals or scores between departments."
            : "Manage your department profile and its active status. Sub-departments listed below are read-only."
        }
      />

      {params.message ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          {params.message}
        </div>
      ) : null}
      {params.error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {params.error}
        </div>
      ) : null}

      {canReshapeHierarchy ? (
        <Card>
          <CardHeader>
            <CardTitle>Create department</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              action={createDepartmentAction}
              className="grid gap-3 md:grid-cols-[1fr_1.5fr_1fr_auto]">
              <input
                name="name"
                required
                maxLength={150}
                placeholder="Department name"
                className="h-9 rounded-md border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
              />
              <input
                name="description"
                placeholder="Description"
                className="h-9 rounded-md border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
              />
              <select
                name="parentId"
                defaultValue=""
                aria-label="Parent department"
                className="h-9 rounded-md border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-900">
                <option value="">No parent (top level)</option>
                {parentOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    Reports to {option.name}
                  </option>
                ))}
              </select>
              <Button type="submit">Create</Button>
            </form>
            <p className="mt-3 text-xs text-slate-500">
              A department cannot report to itself or to one of its own
              sub-departments; the server rejects any parent that would create a
              cycle.
            </p>
          </CardContent>
        </Card>
      ) : null}

      <div className="space-y-4">
        {ordered.map(({ department, depth }) => {
          const referenced =
            department._count.users +
            department._count.scorecards +
            department._count.responsibleActivities;

          const isAdministration = isAdministrationDepartmentName(
            department.name,
          );

          return (
            <Card
              key={department.id}
              style={{ marginLeft: Math.min(depth, 6) * 16 }}>
              <CardContent className="p-5">
                <form
                  action={updateDepartmentAction}
                  className="grid gap-3 lg:grid-cols-[1.2fr_1.6fr_1fr_auto_auto] lg:items-center">
                  <input type="hidden" name="id" value={department.id} />
                  <input
                    name="name"
                    required
                    maxLength={150}
                    defaultValue={department.name}
                    className="h-9 rounded-md border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
                  />
                  <input
                    name="description"
                    defaultValue={department.description ?? ""}
                    placeholder="Description"
                    className="h-9 rounded-md border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
                  />

                  {canReshapeHierarchy ? (
                    <select
                      name="parentId"
                      defaultValue={department.parentId ?? ""}
                      aria-label={`Parent department for ${department.name}`}
                      className="h-9 rounded-md border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-900">
                      <option value="">No parent (top level)</option>
                      {parentOptions
                        .filter((option) => option.id !== department.id)
                        .map((option) => (
                          <option key={option.id} value={option.id}>
                            Reports to {option.name}
                          </option>
                        ))}
                    </select>
                  ) : (
                    <p className="text-xs text-slate-500">
                      {department.parent
                        ? `Reports to ${department.parent.name}`
                        : "Top level"}
                    </p>
                  )}

                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      name="isActive"
                      defaultChecked={department.isActive}
                    />
                    Active
                  </label>
                  <Button type="submit" variant="outline">
                    Save
                  </Button>
                </form>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {isAdministration ? (
                    <Badge
                      variant="outline"
                      className="border-sky-200 bg-sky-50 text-sky-700">
                      Company-wide administrator scope
                    </Badge>
                  ) : null}
                  {!department.canManage ? (
                    <Badge variant="outline" className="text-slate-500">
                      Read only — subordinate department
                    </Badge>
                  ) : null}
                  <Badge variant="outline">
                    {department._count.users} users
                  </Badge>
                  <Badge variant="outline">
                    {department._count.scorecards} scorecards
                  </Badge>
                  <Badge variant="outline">
                    {department._count.responsibleActivities} responsibilities
                  </Badge>
                  {department._count.children > 0 ? (
                    <Badge variant="outline">
                      {department._count.children} sub-departments
                    </Badge>
                  ) : null}

                  {department.canManage && !isAdministration ? (
                    <form action={deleteDepartmentAction} className="ml-auto">
                      <input type="hidden" name="id" value={department.id} />
                      <Button
                        type="submit"
                        variant="destructive"
                        disabled={referenced > 0 || department._count.children > 0}>
                        Delete
                      </Button>
                    </form>
                  ) : null}
                </div>

                {!department.isActive ? (
                  <p className="mt-2 text-xs text-amber-700 dark:text-amber-500">
                    This department is inactive. It no longer appears in
                    dashboards or data-entry pickers, but its history is
                    retained.
                  </p>
                ) : null}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
