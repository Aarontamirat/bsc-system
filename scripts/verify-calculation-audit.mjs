import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const checks = [];
const execute = async (name, args) => {
  const started = Date.now();
  const code = await new Promise((done, reject) => {
    const child = spawn(process.execPath, args, { cwd: root, env: process.env, windowsHide: true, stdio: "inherit" });
    child.on("error", reject);
    child.on("exit", done);
  });
  checks.push({ name, passed: code === 0, elapsedMs: Date.now() - started });
};
for (const file of ["verify-bsc-calculations.ts", "verify-calculation-scenarios.ts", "verify-calculation-parity.ts", "verify-calculation-integration.ts", "verify-report-export.ts", "verify-report-options.ts", "verify-excel.ts", "verify-permissions.ts", "verify-workflow-integration.ts", "verify-access-cumulative-integration.ts"]) {
  await execute(file, ["--conditions=react-server", "--import", "tsx", `scripts/${file}`]);
}
await execute("TypeScript", [resolve(root, "node_modules/typescript/lib/tsc.js"), "--noEmit"]);
await execute("ESLint", [resolve(root, "node_modules/eslint/bin/eslint.js")]);
if (process.argv.includes("--browser")) await execute("Production build and browser", ["--import", "tsx", "scripts/verify-calculation-browser.mjs"]);
const scenarios = ["scenarios", "parity", "integration"].map(kind => JSON.parse(readFileSync(`docs/audits/calculation-${kind}-results.json`, "utf8")));
const result = { completedAt: new Date().toISOString(), checks, passed: checks.every(check => check.passed), countedScenarios: scenarios.reduce((total, result) => total + result.cases, 0), scenarioFailures: scenarios.reduce((total, result) => total + result.failures, 0) };
writeFileSync("docs/audits/calculation-audit-verification.json", JSON.stringify(result, null, 2) + "\n");
console.log(JSON.stringify(result, null, 2));
if (!result.passed) process.exitCode = 1;
