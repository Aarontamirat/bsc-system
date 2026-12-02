"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Shield, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DEPARTMENT_PERMISSIONS,
  type DepartmentAccessGrant,
  type DepartmentPermission,
} from "@/lib/department-permissions";
import { setUserDepartmentAccessAction } from "@/app/actions/admin";

const labels: Record<DepartmentPermission, string> = {
  canView: "View",
  canCreate: "Create scorecards",
  canEdit: "Edit",
  canDelete: "Delete scorecards",
  canReview: "Review",
};
type Department = {
  id: string;
  name: string;
  parentId: string | null;
  isActive: boolean;
};

export function UserDepartmentAccess({
  userId,
  username,
  homeDepartmentId,
  departments,
  grants,
}: {
  userId: string;
  username: string;
  homeDepartmentId: string;
  departments: Department[];
  grants: DepartmentAccessGrant[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [search, setSearch] = useState("");
  const [access, setAccess] = useState<Record<string, DepartmentAccessGrant>>(
    () =>
      Object.fromEntries(grants.map((grant) => [grant.departmentId, grant])),
  );
  const empty = (id: string): DepartmentAccessGrant => ({
    departmentId: id,
    canView: false,
    canCreate: false,
    canEdit: false,
    canDelete: false,
    canReview: false,
  });
  const visible = departments.filter((department) =>
    department.name.toLowerCase().includes(search.toLowerCase()),
  );

  function toggle(
    id: string,
    permission: DepartmentPermission,
    enabled: boolean,
  ) {
    setAccess((current) => {
      const grant = { ...(current[id] ?? empty(id)), [permission]: enabled };
      if (permission === "canView" && !enabled)
        return { ...current, [id]: empty(id) };
      if (enabled) grant.canView = true;
      return { ...current, [id]: grant };
    });
  }

  function grantDirectReports() {
    setAccess((current) => {
      const next = { ...current };
      for (const department of departments.filter(
        (d) => d.id === homeDepartmentId || d.parentId === homeDepartmentId,
      )) {
        next[department.id] = {
          ...(next[department.id] ?? empty(department.id)),
          canView: true,
        };
      }
      return next;
    });
  }

  function save() {
    startTransition(async () => {
      // Submit only permission fields; relation objects never cross the action boundary.
      const payload = departments.map(({ id }) => {
        const grant = access[id] ?? empty(id);
        return {
          departmentId: id,
          canView: grant.canView,
          canCreate: grant.canCreate,
          canEdit: grant.canEdit,
          canDelete: grant.canDelete,
          canReview: grant.canReview,
        };
      });
      const result = await setUserDepartmentAccessAction(userId, payload);
      if (!result.success) {
        toast.error(result.message);
        return;
      }
      toast.success(result.message);
      router.refresh();
    });
  }

  return (
    <details className="mt-4 rounded-lg border bg-muted/20">
      <summary className="flex cursor-pointer items-center gap-2 px-4 py-3 text-sm font-medium">
        <Shield className="h-4 w-4" /> Department access ·{" "}
        {Object.values(access).filter((grant) => grant.canView).length}{" "}
        departments
      </summary>
      <div className="space-y-4 border-t p-4">
        <p className="text-xs text-muted-foreground">
          Set rights for {username}. Each row applies to that department only.
          Edit covers structure, monthly plans and actuals; review allows
          approval or rejection. Removing view removes all rights in that row.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-48 flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <input
              aria-label={`Search departments for ${username}`}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Find a department…"
              className="h-9 w-full rounded-md border bg-background pl-9 pr-3 text-sm"
            />
          </div>
          <Button
            size="sm"
            variant="outline"
            type="button"
            disabled={pending}
            onClick={grantDirectReports}
          >
            Add view: home + direct reports
          </Button>
        </div>
        <div className="max-h-96 overflow-auto rounded-md border">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 bg-muted">
              <tr>
                <th className="min-w-44 px-3 py-3">Department</th>
                {DEPARTMENT_PERMISSIONS.map((permission) => (
                  <th key={permission} className="px-3 py-3 text-center">
                    {labels[permission]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map((department) => (
                <tr key={department.id} className="border-t">
                  <th className="px-3 py-3 font-medium">
                    {department.name}
                    {department.id === homeDepartmentId ? (
                      <span className="ml-2 text-muted-foreground">Home</span>
                    ) : null}
                    {!department.isActive ? (
                      <span className="ml-2 text-muted-foreground">
                        Inactive
                      </span>
                    ) : null}
                  </th>
                  {DEPARTMENT_PERMISSIONS.map((permission) => (
                    <td key={permission} className="px-3 py-3 text-center">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-sky-600"
                        aria-label={`${labels[permission]}: ${department.name} for ${username}`}
                        checked={access[department.id]?.[permission] ?? false}
                        disabled={pending}
                        onChange={(event) =>
                          toggle(
                            department.id,
                            permission,
                            event.target.checked,
                          )
                        }
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {!visible.length ? (
            <p className="p-4 text-sm text-muted-foreground">
              No matching departments.
            </p>
          ) : null}
        </div>
        <div className="flex items-center justify-between gap-4">
          <p className="text-xs text-muted-foreground">
            Rights take effect on the next request, including for users already
            signed in.
          </p>
          <Button type="button" size="sm" disabled={pending} onClick={save}>
            {pending ? "Saving…" : "Save department access"}
          </Button>
        </div>
      </div>
    </details>
  );
}
