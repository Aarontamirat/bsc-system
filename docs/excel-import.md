# Excel Templates and Import

## Purpose

Excel import supports controlled offline preparation of scorecard structure, monthly plans, and monthly actuals. Use only the templates downloaded from **Excel Import** for the selected department, fiscal year, and scorecard.

## Who may import

Users and administrators can open the Excel Import workspace. Server-side scope and review locks are identical to manual entry.

| Account | Structure import | Plans/actuals import |
| --- | --- | --- |
| Company-wide administrator | Any department | Any scorecard |
| Other department administrator | Own department only | Own department’s scorecards only |
| Administrator of a parent department | Cannot write descendants | Cannot write descendants |
| User | Own department only | Own department’s scorecards only |

## Available workflows

| Template | What it changes | Important restriction |
| --- | --- | --- |
| Scorecard structure | Creates a department/year scorecard or replaces an existing draft structure | Submitted/approved structures are locked; cannot replace once monthly plans or actuals exist. |
| Monthly plans | Loads plan values by activity and fiscal month | Only draft/returned plans are editable; saving an import does not submit it. |
| Monthly actuals | Loads actual values by activity and fiscal month | Recorded actuals (including zero) are skipped and reported, never overwritten by import. |

## Download and complete a template

1. Select the intended workflow.
2. Choose the department, fiscal year, and/or scorecard requested by the page.
3. Download the template.
4. Read the **Instructions** sheet before editing the data sheets.
5. Enter or update only the fields the instructions identify as editable.
6. Save the workbook as `.xlsx`.

Templates contain three supporting sheets:

- **Instructions:** tells you how to complete that workflow.
- **Context** (hidden): binds the workbook to the selected department, fiscal year, and scorecard.
- **Lists** (hidden): supplies the permitted unit-of-measure values.

Do not remove, rename, unhide-and-edit, or copy these supporting sheets. Do not alter trusted IDs, expression keys, or prefilled activity/context information.

## Structure template rules

Structure workbooks use unique temporary expression keys such as `P1`, `O2`, and `A3` so the importer can identify parents correctly. Keep keys unique and preserve their parent relationships.

Use valid units and non-negative numeric target/baseline values. Sibling weights must never exceed 100%, and a fully completed scorecard must meet the same 100% validation rules as one built on screen.

When no structure exists, the workbook includes clearly labeled editable example perspectives, objectives, and activities, with both measurement directions. Replace these with your own data; keep the keys linked correctly.

Responsible units accept semicolon-separated names. Unknown or ambiguous department names produce a warning and are preserved as free-text labels; spelling does not block the import.

## Upload, review, and confirm

1. Return to **Excel Import**.
2. Select the same workflow and target used to download the template.
3. Upload the `.xlsx` workbook.
4. Review the preview carefully. It reports items that would be created, changed, overwritten, or rejected.
5. Fix every reported error in the workbook and upload again if necessary.
6. If the preview is correct, explicitly confirm the import.

After import, saved plans and actuals appear in **Plans & Actuals**, including saved zero actuals. Structure verification after import is not approval: submit the structure or plans explicitly through the review controls.

Nothing is saved at upload time. An import is all-or-nothing: one rejected row stops the entire import. Overwrites require explicit confirmation and are verified on the server.

## Safety limits

- Only `.xlsx` workbooks are accepted; macro-enabled `.xlsm` files are refused.
- The upload limit is 5 MB, with bounded sheets and rows.
- Formulas, macros, and external links are never executed. A formula cell is rejected rather than evaluated.
- The workbook’s hidden context must match the selected target.
- Import never deletes existing monthly plans or actuals.

## If an import fails

Read the row-level message. It names the sheet, row, column, current value, and the action needed. Correct the original workbook, save it, and upload again. Do not replace a failed workbook with data copied manually from another scorecard’s template.
