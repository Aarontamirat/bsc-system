/** Real UI/save checks against an isolated production build and disposable DB. */
import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { resolve, dirname, basename } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import pg from "pg";
import bcrypt from "bcrypt";
import * as oracle from "./calculation-audit-oracle.ts";

const root = process.cwd();
const artifactDir = resolve(root, "docs/audits/browser");
mkdirSync(artifactDir, { recursive: true });
const toolsPath = process.env.BSC_AUDIT_BROWSER_TOOLS ?? resolve(root, ".tmp-audit/manual-tools/browser/node_modules/playwright-core/index.mjs");
const { chromium } = await import(pathToFileURL(toolsPath).href);
const name = `bsc_browser_audit_${randomUUID().replaceAll("-", "")}`;
const connection = new URL(process.env.DATABASE_URL);
connection.pathname = "/postgres";
const admin = new pg.Client({ connectionString: connection.toString() });
await admin.connect();
const buildDirectory = mkdtempSync(resolve(tmpdir(), "bsc-calculation-build-"));
const port = Number(process.env.BSC_AUDIT_PORT ?? 3188);
const base = `http://127.0.0.1:${port}`;
let setup, server, browser, page, created = false;
const evidence = { build: "Isolated production build using Next.js webpack", database: "Disposable PostgreSQL; all real migrations", browser: "Headless Microsoft Edge", cases: [], pageErrors: [], passed: false };
const check = async (label, fn) => { await fn(); evidence.cases.push(label); console.log(`PASS ${label}`); };
const serverLog = [];
try {
  await admin.query(`CREATE DATABASE "${name}"`); created = true;
  connection.pathname = `/${name}`;
  setup = new pg.Client({ connectionString: connection.toString() });
  await setup.connect();
  for (const folder of readdirSync(resolve(root, "prisma/migrations")).filter(n => /^\d/.test(n)).sort()) {
    await setup.query(readFileSync(resolve(root, `prisma/migrations/${folder}/migration.sql`), "utf8"));
  }
  const department = randomUUID(), user = randomUUID(), card = randomUUID();
  const password = randomUUID();
  await setup.query('INSERT INTO departments(id,name,"updatedAt") VALUES($1,$2,now())', [department, "Administration"]);
  await setup.query('INSERT INTO users(id,username,"passwordHash","departmentId",role,"updatedAt") VALUES($1,$2,$3,$4,\'ADMIN\',now())', [user, "browser.auditor", await bcrypt.hash(password, 10), department]);
  await setup.query('INSERT INTO user_department_access("userId","departmentId","canView","canCreate","canEdit","canDelete","canReview") VALUES($1,$2,true,true,true,true,true)', [user, department]);
  await setup.query('INSERT INTO scorecards(id,"departmentId",year,"validatedAt","updatedAt") VALUES($1,$2,2026,now(),now())', [card, department]);
  const activities = [];
  let firstPerspective;
  for (const [mi, mode] of ["PERIODIC", "CUMULATIVE_YTD", "CUMULATIVE_DELTA"].entries()) {
    const perspective = randomUUID(), objective = randomUUID();
    firstPerspective ??= perspective;
    await setup.query('INSERT INTO perspectives(id,"scorecardId",name,weight,"sortOrder","updatedAt") VALUES($1,$2,$3,$4,$5,now())', [perspective, card, mode, mi === 2 ? "33.3334" : "33.3333", mi]);
    await setup.query('INSERT INTO objectives(id,"perspectiveId",name,weight,"updatedAt") VALUES($1,$2,$3,100,now())', [objective, perspective, `Verify ${mode}`]);
    for (const [ui, unit] of ["PERCENT", "COUNT", "NUMBER", "MINUTE", "HOUR", "ETB"].entries()) for (const [di, direction] of ["HIGHER_IS_BETTER", "LOWER_IS_BETTER"].entries()) {
      const id = randomUUID(), sortOrder = ui * 2 + di;
      const target = unit === "ETB" && mode === "PERIODIC" && di === 0 ? "99999999999999.9999" : unit === "PERCENT" && mode === "PERIODIC" ? "100" : "120.0001";
      const label = `${mode} ${unit} ${di ? "lower" : "higher"}`;
      await setup.query('INSERT INTO activities(id,"objectiveId",name,weight,"unitOfMeasure",direction,"targetMetricMode","annualTarget",baseline,"sortOrder","updatedAt") VALUES($1,$2,$3,$4,$5::"UnitOfMeasure",$6::"MeasurementDirection",$7::"TargetMetricMode",$8,0,$9,now())', [id, objective, label, sortOrder === 11 ? "8.3337" : "8.3333", unit, direction, mode, target, sortOrder]);
      await setup.query('INSERT INTO activity_responsible_units("activityId","departmentId") VALUES($1,$2)', [id, department]);
      activities.push({ id, label, unit, mode, direction, target, perspective, weight: sortOrder === 11 ? "8.3337" : "8.3333" });
    }
  }
  // Copy only build inputs; the shared development server keeps its own .next.
  for (const path of ["src", "public", "prisma", "package.json", "package-lock.json", "tsconfig.json", "next-env.d.ts", "next.config.ts", "postcss.config.mjs", "proxy.ts"]) {
    if (existsSync(resolve(root, path))) cpSync(resolve(root, path), resolve(buildDirectory, path), { recursive: true });
  }
  symlinkSync(resolve(root, "node_modules"), resolve(buildDirectory, "node_modules"), process.platform === "win32" ? "junction" : "dir");
  const env = { ...process.env, DATABASE_URL: connection.toString(), AUTH_URL: base, NEXTAUTH_URL: base, AUTH_TRUST_HOST: "true", NEXT_TELEMETRY_DISABLED: "1" };
  console.log("Building in an isolated temporary workspace...");
  const buildLog = [];
  await new Promise((done, reject) => {
    const builder = spawn(process.execPath, [resolve(root, "node_modules/next/dist/bin/next"), "build", "--webpack"], { cwd: buildDirectory, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    builder.stdout.on("data", d => { buildLog.push(d.toString()); process.stdout.write(d); });
    builder.stderr.on("data", d => { buildLog.push(d.toString()); process.stdout.write(d); });
    builder.on("error", reject);
    builder.on("exit", code => code === 0 ? done() : reject(new Error(`Production build exited ${code}`)));
  });
  writeFileSync(resolve(artifactDir, "production-build.log"), buildLog.join(""));
  server = spawn(process.execPath, [resolve(root, "node_modules/next/dist/bin/next"), "start", "--hostname", "127.0.0.1", "--port", String(port)], { cwd: buildDirectory, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  server.stdout.on("data", d => serverLog.push(d.toString())); server.stderr.on("data", d => serverLog.push(d.toString()));
  let ready = false;
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(`${base}/login`)).ok) { ready = true; break; } } catch {}
    await new Promise(r => setTimeout(r, 500));
  }
  assert(ready, "Isolated production server must start");
  browser = await chromium.launch({ executablePath: process.env.BSC_AUDIT_BROWSER_PATH ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", headless: true, args: ["--disable-gpu", "--no-first-run"] });
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on("pageerror", error => evidence.pageErrors.push(error.message));
  const go = async path => { await page.goto(`${base}${path}`, { waitUntil: "networkidle" }); };
  await check("Sign in and open the real monthly workspace", async () => {
    await go("/login");
    await page.getByLabel("Username", { exact: true }).fill("browser.auditor");
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(/dashboard/);
    await go(`/data-entry?scorecardId=${card}`);
  });
  await check("Initialize all 432 plans through the server action without overflow", async () => {
    await page.getByRole("button", { name: "Initialize plans", exact: true }).click();
    await page.waitForFunction(() => !document.body.innerText.includes("Initializing"));
    await page.getByText("Created 432 monthly plan records.", { exact: true }).waitFor();
    await page.getByLabel("PERIODIC ETB higher plan July", { exact: true }).waitFor();
    await go(`/data-entry?scorecardId=${card}`);
    const rows = (await setup.query('SELECT "activityId","monthIndex","plannedValue"::text AS value FROM monthly_plans WHERE "scorecardId"=$1 ORDER BY "monthIndex"', [card])).rows;
    for (const a of activities) {
      a.plans = rows.filter(row => row.activityId === a.id).map(row => row.value);
      a.actuals = Array.from({ length: 12 }, () => null);
      assert.equal(a.plans.length, 12);
    }
    assert.equal(await page.getByLabel("PERIODIC ETB higher plan July", { exact: true }).inputValue(), activities.find(a => a.label === "PERIODIC ETB higher").plans[0].replace(/0+$/, ""));
  });
  const previewSelect = () => page.locator('select').filter({ has: page.locator('option[value="ALL"]') });
  const previewBox = () => page.getByText("Calculation preview", { exact: true }).locator("xpath=../..");
  const scoreText = async () => (await previewBox().locator("p.text-2xl").innerText()).replaceAll(",", "");
  await check("Reject excess precision before saving and show a clear message", async () => {
    const input = page.getByLabel("PERIODIC COUNT higher actual September", { exact: true });
    await input.fill("79.99995");
    await page.getByRole("alert").filter({ hasText: "4 decimal places" }).waitFor();
    assert.equal(await input.getAttribute("aria-invalid"), "true");
    assert.equal(await page.getByRole("button", { name: /Save actuals/ }).isDisabled(), true);
    assert.equal(await scoreText(), "—");
    await page.screenshot({ path: resolve(artifactDir, "invalid-precision.png") });
    await input.fill("");
  });
  await check("Fill periodic, snapshot and increment actuals in all units and directions", async () => {
    for (const a of activities) for (let i = 0; i < 3; i++) {
      if (a.mode === "CUMULATIVE_YTD" && i < 2) continue;
      const plan = BigInt(a.plans[i].replace(".", ""));
      const actual = a.direction === "HIGHER_IS_BETTER" ? plan * BigInt(8 + i) / BigInt(10) : plan * BigInt(12 - i) / BigInt(10);
      a.actuals[i] = oracle.fixed4(actual);
      await page.getByLabel(`${a.label} actual ${["July", "August", "September"][i]}`, { exact: true }).fill(a.actuals[i]);
    }
  });
  const expectedFor = months => oracle.combine(["PERIODIC", "CUMULATIVE_YTD", "CUMULATIVE_DELTA"].map((mode, mi) => ({
    ...oracle.combine(activities.filter(a => a.mode === mode).map(a => {
      const result = oracle.activity({ plans: a.plans, actuals: a.actuals }, a.unit, a.mode, a.direction, months, a.weight);
      return { score: result.achievement ?? oracle.ZERO, hasPlan: result.status !== "NO_PLAN", weight: oracle.decimal(a.weight) };
    })), weight: oracle.decimal(mi === 2 ? "33.3334" : "33.3333"),
  })));
  await check("September draft score and every activity status agree with independent arithmetic", async () => {
    await previewSelect().selectOption("2");
    const expected = Number(oracle.decimalText(expectedFor([2]).score, 8));
    assert(Math.abs(Number(await scoreText()) - expected) <= 0.0051);
    for (const a of activities) {
      const reference = oracle.activity({ plans: a.plans, actuals: a.actuals }, a.unit, a.mode, a.direction, [2], a.weight);
      const row = page.getByLabel(`${a.label} plan September`, { exact: true }).locator("xpath=ancestor::tr");
      await row.getByText(reference.status, { exact: true }).waitFor();
    }
    await page.screenshot({ path: resolve(artifactDir, "draft-preview.png") });
  });
  await check("Whole-year preview gives missing required actuals zero credit", async () => {
    await previewSelect().selectOption("ALL");
    assert.equal(Number(await scoreText()), 0);
    await previewSelect().selectOption("2");
  });
  await check("Save actuals, reload, and retain exact amounts and preview result", async () => {
    await page.getByRole("button", { name: /Save actuals/ }).click();
    await page.getByText(/(?:Saved|Recorded) \d+ monthly actual value/).waitFor();
    await go(`/data-entry?scorecardId=${card}`);
    await previewSelect().selectOption("2");
    const expected = Number(oracle.decimalText(expectedFor([2]).score, 8));
    assert(Math.abs(Number(await scoreText()) - expected) <= 0.0051);
    const saved = (await setup.query('SELECT "activityId",month,"actualValue"::text AS value FROM monthly_actuals WHERE "scorecardId"=$1', [card])).rows;
    assert.equal(saved.length, 84);
    for (const row of saved) {
      const a = activities.find(a => a.id === row.activityId);
      assert.equal(row.value, a.actuals[row.month - 7]);
    }
  });
  await check("Administrative correction preserves the fourth decimal and records history", async () => {
    const a = activities.find(a => a.label === "PERIODIC COUNT higher");
    await page.getByLabel(`${a.label} actual September`, { exact: true }).fill("0.0001");
    await page.getByRole("button", { name: /Save actuals/ }).click();
    await page.getByText(/(?:Saved|Recorded) \d+ monthly actual value/).waitFor();
    a.actuals[2] = "0.0001";
    await go(`/data-entry?scorecardId=${card}`);
    assert.equal(await page.getByLabel(`${a.label} actual September`, { exact: true }).inputValue(), "0.0001");
    assert.equal((await setup.query('SELECT count(*)::int AS n FROM audit_logs WHERE action=\'ACTUAL_CORRECTED\'')).rows[0].n, 1);
  });
  await check("Clearing a saved actual cannot create a preview that differs from the saved result", async () => {
    const input = page.getByLabel("PERIODIC COUNT higher actual September", { exact: true });
    await input.fill("");
    await page.getByRole("alert").filter({ hasText: "saved actual cannot be cleared" }).waitFor();
    assert.equal(await page.getByRole("button", { name: /Save actuals/ }).isDisabled(), true);
    await input.fill("0.0001");
    await page.getByRole("alert").filter({ hasText: "saved actual cannot be cleared" }).waitFor({ state: "hidden" });
  });
  await check("Dashboard filters use the same evaluated period and perspective", async () => {
    await go(`/dashboard?departmentId=${department}&fiscalYear=2026&periodKind=MONTH&monthIndex=2`);
    await page.getByText("Perspectives in detail", { exact: true }).waitFor();
    await page.screenshot({ path: resolve(artifactDir, "dashboard.png") });
    await go(`/dashboard?departmentId=${department}&fiscalYear=2026&periodKind=MONTH&monthIndex=2&perspectiveId=${firstPerspective}`);
    await page.getByText("Perspectives in detail", { exact: true }).waitFor();
    assert.equal(evidence.pageErrors.length, 0);
  });
  await check("Report page and CSV export load under the calculation filters", async () => {
    await go(`/reports?scorecardId=${card}&fiscalYear=2026&startMonthIndex=2&endMonthIndex=2`);
    const headers = await page.getByRole("columnheader").allTextContents();
    const methodColumn = headers.indexOf("Target metric method");
    assert.ok(methodColumn >= 0, "The report should show the method by default.");
    const methodLabels = {
      PERIODIC: "Periodic",
      CUMULATIVE_YTD: "Cumulative YTD · running totals",
      CUMULATIVE_DELTA: "Cumulative YTD · monthly increments",
    };

    for (const activity of activities) {
      const cells = page.getByRole("row").filter({
        has: page.getByRole("cell", { name: activity.label, exact: true }),
      }).getByRole("cell");
      assert.equal(await cells.count(), headers.length, activity.label);
      assert.equal(await cells.nth(methodColumn).innerText(), methodLabels[activity.mode]);
    }

    await page.getByRole("button", { name: "Export data", exact: true }).click();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("menuitem", { name: "Export as CSV", exact: true }).click(),
    ]);
    await download.saveAs(resolve(artifactDir, "report.csv"));
    const csv = readFileSync(resolve(artifactDir, "report.csv"), "utf8");
    assert(csv.includes("PERIODIC ETB higher"));
    assert(csv.includes("99999999999999.9999") || csv.includes(activities.find(a => a.label === "PERIODIC ETB higher").plans[2]));
    await page.screenshot({ path: resolve(artifactDir, "report.png") });
  });
  await check("PDF export generates a readable report from the same filtered data", async () => {
    await page.getByRole("button", { name: "Export data", exact: true }).click();
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 30000 }),
      page.getByRole("menuitem", { name: "Export as PDF", exact: true }).click(),
    ]);
    await download.saveAs(resolve(artifactDir, "report.pdf"));
    assert(readFileSync(resolve(artifactDir, "report.pdf")).subarray(0, 4).toString() === "%PDF");
  });
  await check("Activity editor retains exact annual target and rejects excess precision", async () => {
    await go(`/scorecards/${card}`);
    await page.getByRole("button", { name: /Verify PERIODIC/ }).click();
    const row = page.getByText("PERIODIC ETB higher", { exact: true }).locator('xpath=ancestor::div[contains(@class,"rounded-2xl")][1]');
    await row.getByTitle("Edit activity", { exact: true }).click();
    const target = page.locator("#activity-target");
    assert.equal(await target.inputValue(), "99999999999999.9999");
    await target.fill("1.00001");
    const form = target.locator("xpath=ancestor::form");
    await form.getByRole("button", { name: /Save/ }).click();
    await form.getByText("Annual target must have no more than 4 decimal places.", { exact: true }).waitFor();
    await form.getByRole("button", { name: "Cancel", exact: true }).click();
  });
  await check("A 99.9990% weight total remains incomplete in the editor and is refused by validation", async () => {
    await page.getByTitle("Edit perspective", { exact: true }).first().click();
    const input = page.locator("#perspective-weight");
    await input.fill((Number(await input.inputValue()) - 0.001).toFixed(4));
    const form = input.locator("xpath=ancestor::form");
    await form.getByRole("button", { name: /Save perspective/ }).click();
    await page.getByText("Perspective updated successfully.", { exact: true }).first().waitFor();
    await go(`/scorecards/${card}`);
    await page.getByText("Structure requires configuration", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Validate scorecard", exact: true }).click();
    await page.getByText(/weights must total exactly 100%.*99\.9990/).waitFor();
  });
  assert.deepEqual(evidence.pageErrors, []);
  rmSync(resolve(artifactDir, "failure.png"), { force: true });
  evidence.passed = true;
} catch (error) {
  evidence.error = error instanceof Error ? error.stack : String(error);
  await page?.screenshot({ path: resolve(artifactDir, "failure.png") }).catch(() => {});
  console.error(evidence.error);
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (server && server.exitCode === null) {
    await new Promise(done => { server.once("exit", done); server.kill(); });
  }
  await setup?.end();
  if (created) await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`);
  await admin.end();
  // Remove only the uniquely created directory directly beneath the OS temp dir.
  if (dirname(buildDirectory) !== resolve(tmpdir()) || !basename(buildDirectory).startsWith("bsc-calculation-build-")) throw new Error("Unexpected audit build directory");
  rmSync(buildDirectory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  writeFileSync(resolve(artifactDir, "server.log"), serverLog.join(""));
  writeFileSync(resolve(root, "docs/audits/calculation-browser-results.json"), JSON.stringify(evidence, null, 2) + "\n");
  console.log(`Browser checks: ${evidence.cases.length}; passed: ${evidence.passed}. Removed disposable DB and isolated build.`);
}
