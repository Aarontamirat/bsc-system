import "dotenv/config";
import assert from "node:assert/strict";
import { canEditScorecardStructure, assertCanEditScorecardStructure, assertCanCreateDepartmentScorecard, assertCanDeleteDepartmentScorecard } from "../src/lib/department-scope";
import { scopeFromGrants, defaultHomeGrant } from "../src/lib/department-permissions";
import { assertCanReviewSubmission } from "../src/lib/services/review.service";
import { canEditStructureFor } from "../src/lib/services/scorecard-structure.service";

for (const role of ["USER", "ADMIN"] as const) {
  const actor = { userId: "reviewer", role, departmentId: "B", canAdministerAllDepartments: false };
  const scope = scopeFromGrants(actor, [
    defaultHomeGrant("B"),
    { ...defaultHomeGrant("C"), canCreate: false, canEdit: false, canReview: true },
    { ...defaultHomeGrant("unrelated"), canCreate: false },
  ]);
  assert.equal(canEditScorecardStructure(scope, { departmentId: "B", validatedAt: null }), true);
  assert.equal(canEditScorecardStructure(scope, { departmentId: "B", validatedAt: new Date() }), true);
  assert.equal(canEditScorecardStructure(scope, { departmentId: "C", validatedAt: null }), false);
  assert.equal(canEditScorecardStructure(scope, { departmentId: "grandchild", validatedAt: null }), false);
  assert.equal(canEditScorecardStructure(scope, { departmentId: "unrelated", validatedAt: null }), true, "Explicit edit access works outside the home hierarchy.");
  assert.throws(() => assertCanEditScorecardStructure(scope, { departmentId: "C", validatedAt: null }), /permission/);
  assert.throws(() => assertCanCreateDepartmentScorecard(scope, "unrelated"), /create/);
  assert.throws(() => assertCanDeleteDepartmentScorecard(scope, "B"), /delete/);
  assert.doesNotThrow(() => assertCanCreateDepartmentScorecard(scope, "B"));
  for (const status of ["DRAFT", "REJECTED", "SUBMITTED", "APPROVED"] as const) {
    assert.equal(canEditStructureFor(scope, { departmentId: "B", validatedAt: null, status }), status === "DRAFT" || status === "REJECTED");
  }
  for (const kind of ["STRUCTURE", "PLANS"] as const) {
    assert.doesNotThrow(() => assertCanReviewSubmission(actor, scope, { departmentId: "C", reviewerDepartmentId: "B", submittedByUserId: "creator-C" }, kind));
    assert.throws(() => assertCanReviewSubmission(actor, scope, { departmentId: "B", reviewerDepartmentId: "B", submittedByUserId: "creator-B" }, kind), /permission to review/);
    assert.throws(() => assertCanReviewSubmission(actor, scope, { departmentId: "C", reviewerDepartmentId: "B", submittedByUserId: actor.userId }, kind), /own submission/);
    assert.throws(() => assertCanReviewSubmission(actor, scope, { departmentId: "grandchild", reviewerDepartmentId: "B", submittedByUserId: "creator" }, kind), /access/);
  }
  const limitedGlobal = scopeFromGrants({ ...actor, canAdministerAllDepartments: true }, [{ ...defaultHomeGrant("C"), canEdit: false }]);
  assert.equal(canEditScorecardStructure(limitedGlobal, { departmentId: "C", validatedAt: null }), false, "Global account administration must not bypass assigned data rights.");
  assert.throws(() => assertCanDeleteDepartmentScorecard(limitedGlobal, "C"), /delete/);
  const noView = scopeFromGrants(actor, [{ ...defaultHomeGrant("B"), canView: false }]);
  assert.deepEqual(noView.viewableDepartmentIds, []);
  assert.deepEqual(noView.writableDepartmentIds, []);
}
console.log("Explicit department access, independent rights, review separation and workflow locks verified.");
