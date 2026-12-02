/**
 * The single definition of what makes the superior "Administration" department
 * special.
 *
 * The company-wide administrator privilege is derived from an ADMIN account
 * being assigned to the department named "Administration" — never from a
 * hard-coded database ID and never from the ADMIN role alone. Keeping the rule
 * in one dependency-free module means the guards, the services, the admin UI
 * and the Excel importer cannot drift apart.
 */
export const ADMINISTRATION_DEPARTMENT_NAME = "Administration";

export function isAdministrationDepartmentName(name: string): boolean {
  return name.trim().toLocaleLowerCase() === "administration";
}

/** The Administration department must stay active and keep its name. */
export function isProtectedDepartmentName(name: string): boolean {
  return isAdministrationDepartmentName(name);
}
