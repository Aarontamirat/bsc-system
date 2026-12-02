# Illustrated BSC user manual

The November 2026 edition covers the application as implemented: individual department grants, periodic and cumulative target methods, weighted scoring, the two review tracks, monthly plans and actuals, the filtered dashboard, reporting, Excel import, notifications, account settings and mobile use.

## Read or present

- [Download the 41-page PDF manual](./BSC_System_User_Manual.pdf): searchable text, bookmarks and clickable contents.
- [Open the 41-slide training PowerPoint](./BSC_System_User_Manual_Training_2026.pptx): editable text, tables and diagrams, embedded screenshots, linked contents and presenter notes.
- [Browse the chapter outline](./manual-outline.md).
- [Preview the cover](./previews/page-01.png).

The artifacts use a matching 16:9 landscape layout with numbered guides, screenshot callouts, comparison tables, worked calculations and quick-reference pages. Text and diagram elements in the PowerPoint are editable; application screenshots are raster images.

Screenshots show fictional demonstration records captured from the real application. Available menus, departments and actions depend on each account's rights. The original `docs/BSC_System_User_Manual_Training.pptx` has been retained.

The calculation audit edition adds decimal entry rules, exact annual target distribution, Excel precision guidance, and the distinction between rounded display labels and full-precision scoring. See the [calculation audit](../audits/calculation-audit-2026-11-06.md) for findings and verification evidence.

## Maintain the artifacts

Content and layout live in [`scripts/docs/build-user-manual.py`](../../scripts/docs/build-user-manual.py). Screenshots live in [`screenshots/`](./screenshots/), with a capture manifest identifying the demonstration context. The builder produces both formats from the same content and checks text layout, page/slide counts, searchable titles and screenshot embedding. It also creates page previews and contact sheets for visual inspection.

Install authoring dependencies separately from the application's Node dependencies:

```powershell
python -m pip install --target .tmp-audit/manual-tools/python python-pptx reportlab 'PyMuPDF<2'
python scripts/docs/build-user-manual.py
```

The current authoring script uses Segoe UI fonts from `C:/Windows/Fonts` and builds both files into `docs/manual/`. PowerPoint uses the same installed font; the PDF embeds it. Document tools are not application dependencies.

## Refresh the real screenshots

Screenshot capture requires a current production build, the configured local PostgreSQL server with permission to create disposable databases, Edge, and `playwright-core`. The capture script uses the configured credentials only to create a separate `bsc_manual_<uuid>` database. It applies the migrations there, inserts fictional records, starts its own production preview on port 3187, captures the screens, then stops the preview and removes its database. It does not modify application business records.

```powershell
npm install --prefix .tmp-audit/manual-tools/browser --no-audit --no-fund playwright-core
# Build when a current production build is not already available.
npm run build
node scripts/docs/capture-manual.mjs
python scripts/docs/build-user-manual.py
```

Run capture after stopping an active development server if rebuilding would share its `.next` directory. `BSC_MANUAL_BROWSER_TOOLS` may point to a different `playwright-core/index.mjs` installation.

When a screen or business rule changes, update the relevant manual content, refresh screenshots as needed, rebuild both artifacts and inspect the previews. Check actual UI button labels and calculation rules against their authoritative source modules.
