/** Capture real application screens using demonstration data in a disposable DB.
 * Needs an existing production build and playwright-core (see docs/manual/README.md).
 * Does not read or change business data in the configured application database.
 */
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import pg from "pg";
import bcrypt from "bcrypt";
import ExcelJS from "exceljs";

const root = process.cwd();
const assetDir = resolve(root, "docs/manual/screenshots");
mkdirSync(assetDir, { recursive: true });
const browserTools = process.env.BSC_MANUAL_BROWSER_TOOLS ?? resolve(root, ".tmp-audit/manual-tools/browser/node_modules/playwright-core/index.mjs");
const { chromium } = await import(pathToFileURL(browserTools).href);
const databaseName = `bsc_manual_${randomUUID().replaceAll("-", "")}`;
const connection = new URL(process.env.DATABASE_URL);
connection.pathname = "/postgres";
const administrative = new pg.Client({ connectionString: connection.toString() });
await administrative.connect();
let setup, server, browser, created = false;
const port = 3187;
const base = `http://127.0.0.1:${port}`;
const manifest = { data: "Demonstration data; no real business records", fiscalYear: "FY2026/2027", capturedAt: new Date().toISOString(), screenshots: [] };
try {
  await administrative.query(`CREATE DATABASE "${databaseName}"`);
  created = true;
  connection.pathname = `/${databaseName}`;
  setup = new pg.Client({ connectionString: connection.toString() });
  await setup.connect();
  const migrations = readdirSync(resolve(root, "prisma/migrations")).filter(name => /^\d/.test(name)).sort();
  for (const name of migrations) await setup.query(readFileSync(resolve(root, `prisma/migrations/${name}/migration.sql`), "utf8"));
  const ids = Object.fromEntries(["adminDept", "operations", "customer", "field", "people", "admin", "user", "reviewer", "current", "draft", "pending"].map(name => [name, randomUUID()]));
  for (const [id, name, parentId, description] of [
    [ids.adminDept, "Administration", null, "System accounts and department access"],
    [ids.operations, "Operations", null, "Service delivery and operational performance"],
    [ids.customer, "Customer Service", ids.operations, "Customer care and complaint resolution"],
    [ids.field, "Field Support", ids.customer, "Regional service support"],
    [ids.people, "People & Learning", null, "Training and organizational development"],
  ]) await setup.query('INSERT INTO departments (id,name,"parentId",description,"updatedAt") VALUES ($1,$2,$3,$4,now())',[id,name,parentId,description]);
  const password = randomUUID();
  const hash = await bcrypt.hash(password, 10);
  for (const [id, username, departmentId, role] of [[ids.admin,"system.admin",ids.adminDept,"ADMIN"],[ids.user,"reporting.user",ids.operations,"USER"],[ids.reviewer,"assigned.reviewer",ids.operations,"USER"]]) {
    await setup.query('INSERT INTO users (id,username,"passwordHash","departmentId",role,"updatedAt") VALUES ($1,$2,$3,$4,$5::"UserRole",now())',[id,username,hash,departmentId,role]);
  }
  for (const departmentId of [ids.adminDept,ids.operations,ids.customer,ids.field,ids.people]) await setup.query('INSERT INTO user_department_access ("userId","departmentId","canView","canCreate","canEdit","canDelete","canReview") VALUES ($1,$2,true,true,true,true,true)',[ids.admin,departmentId]);
  for (const [userId, departmentId, create, edit, review] of [[ids.user,ids.operations,true,true,false],[ids.user,ids.customer,false,false,true],[ids.reviewer,ids.operations,false,false,true],[ids.reviewer,ids.customer,false,false,true]]) await setup.query('INSERT INTO user_department_access ("userId","departmentId","canView","canCreate","canEdit","canReview") VALUES ($1,$2,true,$3,$4,$5)',[userId,departmentId,create,edit,review]);
  const perspectives = [
    { name:"Financial", weight:30, objective:"Deliver value within budget", activities:[
      {name:"Revenue delivered",unit:"ETB",mode:"CUMULATIVE_YTD",direction:"HIGHER_IS_BETTER",target:1200000,baseline:900000,weight:60,monthly:100000,actuals:[90000,185000,270000,365000]},
      {name:"Budget variance",unit:"PERCENT",mode:"PERIODIC",direction:"LOWER_IS_BETTER",target:5,baseline:9,weight:40,monthly:5,actuals:[4,6,5,4.5]},
    ]},
    { name:"Customer",weight:30,objective:"Improve customer experience",activities:[
      {name:"Service satisfaction",unit:"PERCENT",mode:"PERIODIC",direction:"HIGHER_IS_BETTER",target:90,baseline:78,weight:60,monthly:90,actuals:[86,88,84,91]},
      {name:"Cases resolved",unit:"COUNT",mode:"CUMULATIVE_DELTA",direction:"HIGHER_IS_BETTER",target:1200,baseline:950,weight:40,monthly:100,actuals:[80,100,60,120]},
    ]},
    {name:"Internal Process",weight:25,objective:"Strengthen service reliability",activities:[
      {name:"Response time",unit:"MINUTE",mode:"PERIODIC",direction:"LOWER_IS_BETTER",target:120,baseline:180,weight:60,monthly:10,actuals:[12,9,11,8]},
      {name:"Compliance reviews",unit:"COUNT",mode:"PERIODIC",direction:"HIGHER_IS_BETTER",target:48,baseline:36,weight:40,monthly:4,actuals:[4,3,2,4]},
    ]},
    {name:"Learning & Growth",weight:15,objective:"Build team capability",activities:[
      {name:"Team training",unit:"HOUR",mode:"PERIODIC",direction:"HIGHER_IS_BETTER",target:240,baseline:160,weight:60,monthly:20,actuals:[18,20,16,null]},
      {name:"Improvement points",unit:"NUMBER",mode:"PERIODIC",direction:"HIGHER_IS_BETTER",target:120,baseline:90,weight:40,monthly:10,actuals:[9,12,10,11]},
    ]},
  ];
  let financialId;
  for (const [cardId,year,departmentId,status,planStatus,populate] of [[ids.current,2026,ids.operations,"APPROVED","APPROVED",true],[ids.draft,2027,ids.operations,"DRAFT","DRAFT",false],[ids.pending,2026,ids.customer,"SUBMITTED","DRAFT",false]]) {
    await setup.query('INSERT INTO scorecards (id,"departmentId",year,status,"planStatus","validatedAt","validatedByUserId","submittedAt","submittedByUserId","reviewerDepartmentId","reviewedAt","reviewedByUserId","planSubmittedAt","planSubmittedByUserId","planReviewedAt","planReviewedByUserId","updatedAt") VALUES ($1,$2,$3,$4::"ReviewStatus",$5::"ReviewStatus",now(),$6,now(),$7,$8,$9,$10,$11,$12,$13,$14,now())', [cardId,departmentId,year,status,planStatus,ids.user,ids.user,departmentId===ids.customer?ids.operations:null,status==="APPROVED"?new Date():null,status==="APPROVED"?ids.reviewer:null,planStatus==="APPROVED"?new Date():null,planStatus==="APPROVED"?ids.user:null,planStatus==="APPROVED"?new Date():null,planStatus==="APPROVED"?ids.reviewer:null]);
    for (const [pi,p] of perspectives.entries()) {
      const perspectiveId = randomUUID(), objectiveId = randomUUID();
      if(cardId===ids.current&&pi===0) financialId=perspectiveId;
      await setup.query('INSERT INTO perspectives (id,"scorecardId",name,weight,"sortOrder","updatedAt") VALUES ($1,$2,$3,$4,$5,now())',[perspectiveId,cardId,p.name,p.weight,pi]);
      await setup.query('INSERT INTO objectives (id,"perspectiveId",name,weight,"updatedAt") VALUES ($1,$2,$3,100,now())',[objectiveId,perspectiveId,p.objective]);
      for (const [ai,a] of p.activities.entries()) {
        const activityId=randomUUID();
        await setup.query('INSERT INTO activities (id,"objectiveId",name,weight,"unitOfMeasure",direction,"targetMetricMode","annualTarget",baseline,remark,"sortOrder","updatedAt") VALUES ($1,$2,$3,$4,$5::"UnitOfMeasure",$6::"MeasurementDirection",$7::"TargetMetricMode",$8,$9,$10,$11,now())',[activityId,objectiveId,a.name,a.weight,a.unit,a.direction,a.mode,a.target,a.baseline,"Demonstration metric for staff training",ai]);
        await setup.query('INSERT INTO activity_responsible_units ("activityId","departmentId") VALUES ($1,$2)',[activityId,departmentId]);
        if(populate) for(let mi=0;mi<12;mi++) {
          const value=a.mode==="CUMULATIVE_YTD"?a.monthly*(mi+1):a.monthly;
          await setup.query('INSERT INTO monthly_plans (id,"scorecardId","activityId",year,"monthIndex","plannedValue","createdByUserId","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,now())',[randomUUID(),cardId,activityId,year,mi,value,ids.user]);
          if(mi<a.actuals.length&&a.actuals[mi]!==null) await setup.query('INSERT INTO monthly_actuals (id,"scorecardId","activityId",year,month,"actualValue","createdByUserId","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,now())',[randomUUID(),cardId,activityId,mi<6?year:year+1,(mi+6)%12+1,a.actuals[mi],ids.user]);
        }
      }
    }
  }
  for(const [cardId,kind,from,to,actorId,actorName,comment] of [[ids.current,"STRUCTURE","DRAFT","SUBMITTED",ids.user,"reporting.user",null],[ids.current,"STRUCTURE","SUBMITTED","APPROVED",ids.reviewer,"assigned.reviewer","Weights and target methods confirmed."],[ids.current,"PLANS","DRAFT","SUBMITTED",ids.user,"reporting.user",null],[ids.current,"PLANS","SUBMITTED","APPROVED",ids.reviewer,"assigned.reviewer","Monthly targets align with the delivery schedule."],[ids.pending,"STRUCTURE","DRAFT","SUBMITTED",ids.user,"reporting.user",null]]) await setup.query('INSERT INTO review_events (id,"scorecardId",kind,"fromStatus","toStatus","actorId","actorName",comment) VALUES ($1,$2,$3::"ReviewKind",$4::"ReviewStatus",$5::"ReviewStatus",$6,$7,$8)',[randomUUID(),cardId,kind,from,to,actorId,actorName,comment]);
  for(const [userId,kind,title,body,link] of [[ids.user,"STRUCTURE_REVIEW_REQUESTED","Customer Service: structure needs review","Review the submitted FY2026/2027 structure and its weights.",`/scorecards/${ids.pending}#structure-review`],[ids.user,"PLANS_APPROVED","Operations: monthly plans approved","Monthly targets align with the delivery schedule.",`/data-entry?scorecardId=${ids.current}`],[ids.reviewer,"STRUCTURE_REVIEW_REQUESTED","Operations: structure needs review","Open the scorecard and confirm the submitted structure.",`/scorecards/${ids.current}#structure-review`]]) await setup.query('INSERT INTO notifications (id,"userId",kind,title,body,link) VALUES ($1,$2,$3::"NotificationKind",$4,$5,$6)',[randomUUID(),userId,kind,title,body,link]);
  const log=[];
  server=spawn(process.execPath,[resolve(root,"node_modules/next/dist/bin/next"),"start","--hostname","127.0.0.1","--port",String(port)],{cwd:root,env:{...process.env,DATABASE_URL:connection.toString(),AUTH_URL:base,NEXTAUTH_URL:base,AUTH_TRUST_HOST:"true",NEXT_TELEMETRY_DISABLED:"1"},windowsHide:true,stdio:["ignore","pipe","pipe"]});
  server.stdout.on("data",d=>log.push(d.toString()));server.stderr.on("data",d=>log.push(d.toString()));
  let ready=false;
  for(let i=0;i<80;i++) {try{const r=await fetch(`${base}/login`);if(r.ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,500));}
  if(!ready) throw new Error(`Manual preview server failed: ${log.join("").slice(-2200)}`);
  browser=await chromium.launch({executablePath:"C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",headless:true,args:["--disable-gpu","--no-first-run"]});
  const context=await browser.newContext({viewport:{width:1440,height:960},deviceScaleFactor:1.5,colorScheme:"light"});
  context.setDefaultTimeout(12000);
  const page=await context.newPage();
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  const go=async path=>{await page.goto(`${base}${path}`,{waitUntil:"networkidle"});await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(250);};
  const snap=async(name,locator)=>{await page.mouse.move(0,0);const target=locator??page;await target.screenshot({path:resolve(assetDir,`${name}.png`),animations:"disabled"});manifest.screenshots.push(`${name}.png`);console.log(`Captured ${name}`);};
  const login=async username=>{await go("/login");await page.getByLabel("Username",{exact:true}).fill(username);await page.getByLabel("Password",{exact:true}).fill(password);await page.getByRole("button",{name:"Sign in",exact:true}).click();await page.waitForURL(/dashboard/);await page.waitForLoadState("networkidle");};
  await go("/login");await snap("01-sign-in");
  await login("reporting.user");
  const dash=`/dashboard?departmentId=${ids.operations}&fiscalYear=2026&periodKind=YTD&monthIndex=2`;
  await go(dash);await snap("02-dashboard");
  await snap("03-dashboard-filters",page.getByText("Focus your dashboard",{exact:true}).locator("xpath=../.."));
  const pie=page.getByText("Perspectives in detail",{exact:true}).locator("xpath=../..");
  await snap("04-perspectives",pie);
  await go(dash.replace("monthIndex=2","monthIndex=3"));
  const insights=page.getByText("Activities needing attention",{exact:false});
  if(await insights.count()) {await insights.first().scrollIntoViewIfNeeded();await snap("05-dashboard-attention");}
  else {await page.evaluate(()=>window.scrollTo(0,900));await snap("05-dashboard-attention");}
  await go(`${dash}&perspectiveId=${financialId}`);await snap("06-dashboard-perspective-filter");
  await go("/scorecards");await snap("07-scorecard-list");
  await page.getByRole("button",{name:/New Scorecard/}).click();await snap("08-create-scorecard",page.getByRole("dialog"));await page.keyboard.press("Escape");
  await go(`/scorecards/${ids.draft}`);
  await page.getByRole("button",{name:/Deliver value within budget/}).click();
  await page.getByRole("button",{name:/Financial/}).first().scrollIntoViewIfNeeded();await snap("09-scorecard-editor");
  const edit=page.getByTitle("Edit activity",{exact:true}).first();
  await edit.click();const form=page.locator("form").filter({has:page.locator("#activity-name")});
  await snap("10-activity-settings",form);
  await go(`/data-entry?scorecardId=${ids.current}`);const preview=page.locator("select").filter({has:page.locator('option[value="ALL"]')});
  await preview.selectOption("2");await snap("11-plans-actuals");
  const table=page.locator("table").first();await snap("12-monthly-table",table);
  await go(`/data-entry?scorecardId=${ids.draft}`);
  await page.getByRole("button",{name:"Initialize plans",exact:true}).click();
  await page.getByLabel("Cases resolved plan July",{exact:true}).fill("110");
  await snap("13-draft-plans");
  await context.clearCookies();await login("assigned.reviewer");
  await go(`/scorecards/${ids.pending}`);await page.locator("#structure-review").scrollIntoViewIfNeeded();await snap("14-review-submission",page.locator("#structure-review"));
  await context.clearCookies();await login("reporting.user");
  await go(`/scorecards/${ids.current}`);await snap("15-approved-review",page.locator("#structure-review").locator("xpath=.."));
  await go(`/reports?scorecardId=${ids.current}&fiscalYear=2026&startMonthIndex=0&endMonthIndex=2`);await snap("16-reports");
  const reportOptions=page.getByText("Report options",{exact:true});if(await reportOptions.count()){await reportOptions.first().scrollIntoViewIfNeeded();await snap("17-report-options");}
  else {await page.evaluate(()=>window.scrollTo(0,450));await snap("17-report-options");}
  await go("/admin/import");await page.locator('input[name="importKind"][value="actuals"]').check();await page.locator("#import-scorecard").selectOption(ids.current);await snap("18-excel-import");
  const templateHref=await page.locator("a[download]").first().getAttribute("href");
  const template=await context.request.get(`${base}${templateHref}`);
  if(!template.ok()) throw new Error(`Template download failed: ${template.status()}`);
  const workbookPath=resolve(root,".tmp-audit/manual-demo-actuals.xlsx");
  const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(await template.body());
  const actualSheet=workbook.getWorksheet("Actuals");
  if(actualSheet) actualSheet.eachRow((row,index)=>{if(index>1 && row.values.some(value=>String(value).includes("Team training"))) { for(let col=1;col<=row.cellCount;col++){const header=String(actualSheet.getRow(1).getCell(col).value);if(/oct/i.test(header))row.getCell(col).value=18;} }});
  await workbook.xlsx.writeFile(workbookPath);
  await page.locator("#import-file").setInputFiles(workbookPath);await page.getByRole("button",{name:"Check the workbook",exact:true}).click();await page.getByText("Check result",{exact:false}).first().waitFor({timeout:20000});
  await page.getByText("Check result",{exact:false}).first().scrollIntoViewIfNeeded();await snap("19-import-preview");
  await go(dash);await page.getByRole("button",{name:/Notifications, /}).click();await snap("20-notifications");await page.keyboard.press("Escape");
  await go("/admin/users");await snap("21-account-settings");
  await page.setViewportSize({width:430,height:932});await go(dash);await snap("22-dashboard-mobile");await page.setViewportSize({width:1440,height:960});
  await context.clearCookies();await login("system.admin");
  await go("/admin/departments");await snap("23-departments");
  await go("/admin/users");await snap("24-users");
  const access=page.locator("details").filter({has:page.getByLabel("Search departments for reporting.user",{exact:true})});
  await access.locator("summary").click();await snap("25-department-access",access);
  await go(`/data-entry?scorecardId=${ids.current}`);await snap("26-admin-corrections");
  manifest.pageErrors=errors;
  writeFileSync(resolve(assetDir,"manifest.json"),JSON.stringify(manifest,null,2)+"\n");
  if(errors.length) throw new Error(`Browser errors: ${errors.join("; ")}`);
  console.log(`Captured ${manifest.screenshots.length} real screenshots.`);
} finally {
  if(browser) await browser.close();
  if(server) {server.kill();await new Promise(r=>server.once("exit",r));}
  if(setup) await setup.end();
  if(created) {
    if(!/^bsc_manual_[a-f0-9]{32}$/.test(databaseName)) throw new Error("Unsafe disposable database name");
    await administrative.query(`DROP DATABASE "${databaseName}" WITH (FORCE)`);
  }
  await administrative.end();
  console.log("Manual capture server stopped; disposable database removed.");
}
