"""Build a matching, searchable PDF and editable PowerPoint user manual.

Run from the repository root. Dependencies and screenshot capture instructions
are documented in docs/manual/README.md. No application/database writes occur.
"""
from pathlib import Path
import sys
import math
import json
from io import BytesIO

ROOT = Path(__file__).resolve().parents[2]
LOCAL_TOOLS = ROOT / ".tmp-audit/manual-tools/python"
if LOCAL_TOOLS.exists():
    sys.path.insert(0, str(LOCAL_TOOLS))

from PIL import Image, ImageDraw
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.colors import HexColor
from reportlab.lib.utils import ImageReader
from pptx import Presentation
from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR

OUT = ROOT / "docs/manual"
SHOTS = OUT / "screenshots"
OUT.mkdir(parents=True, exist_ok=True)
FONT_DIR = Path("C:/Windows/Fonts")
for key, filename in [("UI", "segoeui.ttf"), ("UI-Bold", "segoeuib.ttf"), ("UI-Light", "segoeuil.ttf")]:
    pdfmetrics.registerFont(TTFont(key, str(FONT_DIR / filename)))

W, H = 13.333333, 7.5
NAVY = "101D35"
INK = "15233C"
MUTED = "54657D"
PAPER = "F3F6FB"
WHITE = "FFFFFF"
BORDER = "DCE4EF"
BLUE = "1479D3"
TEAL = "087F8C"
VIOLET = "7351C8"
AMBER = "A96B13"
GREEN = "128563"
RED = "B64656"
PALE_BLUE = "E8F3FF"
PALE_TEAL = "E7F5F2"
PALE_AMBER = "FFF4DD"
CHAPTER_COLORS = {"Start here": BLUE, "Access & accounts": VIOLET, "Build a scorecard": TEAL, "Metrics & calculations": AMBER, "Plans, actuals & review": BLUE, "Explore performance": TEAL, "Reports & Excel": VIOLET, "Daily reference": BLUE}

pages = []
def page(section, title, subtitle="", kind="cards", **kwargs):
    item = dict(section=section, title=title, subtitle=subtitle, kind=kind, **kwargs)
    pages.append(item)
    return item

page("Start here", "Make performance\nclear.", "BSC SYSTEM  /  USER MANUAL & TRAINING GUIDE", "cover")
page("Start here", "Find the guide you need", "Use the PDF contents links, or the matching slide numbers in PowerPoint.", "contents")
page("Start here", "Understand the scorecard", "One department. One fiscal year. A consistent path from strategy to results.", "hierarchy")
page("Start here", "Read the fiscal calendar", "The reporting year starts in July and ends in June of the next calendar year.", "calendar")
page("Start here", "Sign in and find your workspace", "Use the address and account supplied by your administrator.", "screen", shot="01-sign-in", crop=(.60,.15,.96,.86), steps=[
    ("Sign in", "Enter your username and password, then select Sign in."),
    ("Choose your task", "Use Dashboard, Scorecards, Plans & Actuals, Consolidated Reports or Excel Import."),
    ("Confirm your context", "Check the department, fiscal year and reporting period before working."),
    ("Finish securely", "Open the account menu at the top right and select Sign out. Your session lasts up to eight hours.")], note="If sign-in fails, check your credentials and whether your account or home department is inactive.")
page("Access & accounts", "Your role and your rights", "Account administration and department data permissions are separate.", "permissions")
page("Access & accounts", "Assign department access", "For an ADMIN account whose home department is Administration.", "screen", shot="25-department-access", steps=[
    ("Open the user", "Go to Users and expand that person's Department access panel."),
    ("Select departments", "Search for any department. Each row grants access only to that department."),
    ("Set the rights", "Select View, Create scorecards, Edit, Delete scorecards and Review as needed."),
    ("Save and confirm", "Select Save department access. Changes are audited and apply on the next request.")], note="Add view: home + direct reports adds View to those rows only. It does not grant deeper descendants or editing rights.")
page("Access & accounts", "Set up departments and accounts", "Global administrators manage the organization setup; department admins have home-department management.", "admin")
page("Build a scorecard", "Create the annual scorecard", "A department can have one scorecard for a given fiscal year.", "screen", shot="08-create-scorecard", steps=[
    ("Open Scorecards", "Select + New Scorecard. You need Create access for the department."),
    ("Select the owner", "Choose the department the scorecard belongs to."),
    ("Choose the year", "Choose the fiscal year, for example FY2026/2027."),
    ("Build the draft", "Create the scorecard, then add perspectives, objectives and activities with Edit access.")], note="If that department/year already exists, open its current scorecard. Do not create a duplicate for corrected results.")
page("Build a scorecard", "Build and verify the structure", "Work from broad priorities down to the activities that receive monthly data.", "screen", shot="09-scorecard-editor", crop=(.2,.08,1,.97), steps=[
    ("Add perspectives", "Create strategic areas and allocate their weights to total 100%."),
    ("Add objectives", "Under each perspective, define outcomes and allocate objective weights to 100%."),
    ("Add activities", "Expand an objective, add its measures and allocate activity weights to 100%."),
    ("Validate, then submit", "Select Validate scorecard, then Submit for review. Validation does not approve the structure.")], note="Editing a verified draft clears validation. Submitted and approved structures lock until returned or reopened.")
page("Build a scorecard", "Configure each activity", "The unit, direction and target method each answer a different question.", "screen", shot="10-activity-settings", steps=[
    ("Name and weight", "Use a measurable activity name and set its importance within the objective."),
    ("Unit and direction", "Choose the measurement unit and whether higher or lower values are better."),
    ("Target and method", "Set the annual target and how monthly entries represent progress."),
    ("Baseline and ownership", "Record the starting value, at least one responsible unit, and useful remarks.")], note="Choose Target metric method before saving plans or actuals. Once monthly data exists, the method cannot be changed.", markers=[(1,.05,.06),(2,.89,.10),(3,.05,.34),(4,.05,.68)])
page("Metrics & calculations", "Units: what the numbers mean", "Use one consistent unit for an activity's targets, baseline and actuals.", "units")
page("Metrics & calculations", "Choose the target metric method", "The method describes how a month's value should be entered and used for scoring.", "methods")
page("Metrics & calculations", "Periodic: measure the selected months", "Use this for standalone monthly results, such as a monthly satisfaction rate.", "periodic")
page("Metrics & calculations", "Running totals: enter the YTD snapshot", "Cumulative YTD · running totals   /   CUMULATIVE_YTD", "snapshot")
page("Metrics & calculations", "Monthly increments: add this month's progress", "Cumulative YTD · monthly increments   /   CUMULATIVE_DELTA", "delta")
page("Metrics & calculations", "Annual targets become monthly plans", "Initialize plans creates missing monthly records; it preserves existing monthly plans.", "initialize")
page("Metrics & calculations", "Enter and read decimal values", "Targets, baselines, monthly plans and actuals support up to four decimal places.", "precision")
page("Metrics & calculations", "Achievement follows measurement direction", "The system compares actual versus plan, then caps reported achievement at 100%.", "achievement")
page("Metrics & calculations", "Weights turn achievement into a score", "Each level is weighted within its parent, and sibling weights must total 100%.", "weights")
page("Metrics & calculations", "Follow a complete score calculation", "A worked example with fully planned activities and complete actuals.", "rollup")
page("Metrics & calculations", "Blank, zero and no plan are different", "Check completeness before interpreting a performance percentage.", "missing")
page("Plans, actuals & review", "Understand the two review tracks", "Scorecard structure and monthly plans are reviewed separately.", "workflow")
page("Plans, actuals & review", "Review a submitted scorecard or plan", "Review access allows decisions; Edit access is a separate permission.", "screen", shot="14-review-submission", steps=[
    ("Open the request", "Use the notification bell, dashboard review queue or scorecard review panel."),
    ("Check the evidence", "Inspect perspectives, objectives, activities, units, target methods and weights."),
    ("Review plans separately", "Follow Review plans, actuals and calculated scores to inspect the monthly schedule."),
    ("Record the decision", "Approve if correct, or Return for revision with a required explanation.")], note="Reviewers need View and Review access to the owning department. Ordinary users cannot approve their own submission.")
page("Plans, actuals & review", "Prepare and submit draft plans", "Initialization is a starting schedule that you should adjust to the real delivery plan.", "screen", shot="13-draft-plans", crop=(.2,.08,1,.99), steps=[
    ("Select the scorecard", "Open Plans & Actuals for the correct department and fiscal year."),
    ("Initialize missing plans", "Select Initialize plans, then adjust draft targets for seasonal or uneven work."),
    ("Preview and save", "Select Preview period, check calculations and select Save draft plans."),
    ("Send plans for review", "After structure approval, submit the saved plans for an assigned reviewer's decision.")], note="Unsaved edits affect the preview only. Save them before submitting. Approved or submitted plans are locked.")
page("Plans, actuals & review", "Enter actuals once, with confidence", "Check the activity, month, unit and target method before saving.", "screen", shot="12-monthly-table", crop=(0,0,.60,.49), steps=[
    ("Find the activity", "Open Plans & Actuals and locate its perspective and objective."),
    ("Use the Actual row", "Enter a standalone value, running total or monthly increment as the method requires."),
    ("Check the result", "Use Preview period to inspect the chosen month or whole-year calculation."),
    ("Save actuals", "Wait for the success message and confirm the saved values. Recorded cells lock.")], note="Enter 0 only for a verified result of zero. Leave unreported results blank; do not fill them with assumed zeros.")
page("Plans, actuals & review", "Correct results through the audit workflow", "Saved actuals, including zero, are protected from ordinary overwrite.", "corrections")
page("Explore performance", "Focus your dashboard", "All numerical panels follow the selected department, period and perspective.", "screen", shot="02-dashboard", crop=(.2,.08,.99,.73), steps=[
    ("Choose the department", "Only active departments with your View access are available."),
    ("Choose the period", "Set fiscal year, Month, Quarter, Year to date or Whole fiscal year, then the endpoint."),
    ("Focus the perspective", "Choose All perspectives or one strategic area. Filters update the metrics."),
    ("Take the next action", "Use Enter results / View monthly results or Open report for the selected context.")], note="Cumulative activities still include July through the selected period end, even when the period filter is Month or Quarter.", markers=[(1,.11,.49),(2,.48,.49),(3,.87,.49)])
page("Explore performance", "Read the perspectives pie chart", "A slice's share and a perspective's achievement percentage describe different things.", "pie")
page("Explore performance", "Turn trends and gaps into action", "Use achievement, reporting coverage and review status together.", "screen", shot="05-dashboard-attention", crop=(.2,.08,.99,.99), steps=[
    ("Read the trend", "The full-year trend follows the selected department and perspective."),
    ("Interpret each point", "Periodic metrics show monthly performance; cumulative metrics show progress since July."),
    ("Check missing reporting", "Future months without reported actuals are gaps. Coverage shows required entries received."),
    ("Follow up", "Open activities needing attention or outstanding reviews and act with your assigned rights.")], note="A high score can coexist with incomplete planning. Read Planned activities and Actuals recorded alongside achievement.")
page("Reports & Excel", "Build a report for the right audience", "Consolidated Reports displays permitted scorecards and departments as separate groups.", "screen", shot="16-reports", crop=(.2,.08,.99,.99), steps=[
    ("Set the scope", "Choose the scorecard, department or accessible departments you need."),
    ("Set the fiscal period", "Select fiscal year and a forward start/end month range."),
    ("Choose the detail", "Use report options for sections, levels, columns, monthly detail and filters."),
    ("Read the notices", "Confirm active filters, unavailable values and hidden rows before sharing.")], note="For cumulative activities, scoring uses July through the range's endpoint. Other units and departments are never summed into one raw total.")
page("Reports & Excel", "Export a clear, traceable report", "Exports retain scope, period, options and generation details.", "exports")
page("Reports & Excel", "Prepare an Excel workbook", "Use the system's template for the exact workflow and reporting context.", "screen", shot="18-excel-import", crop=(.2,.28,.99,.99), steps=[
    ("Choose the workflow", "Select Scorecard structure, Monthly plans or Monthly actuals."),
    ("Choose the target", "Set the department/year or scorecard, then download its template."),
    ("Read Instructions", "Enter only permitted data cells and follow each activity's target method."),
    ("Keep the workbook intact", "Preserve Context, Lists, trusted IDs and reference information. Save as .xlsx.")], note="Structure import requires the appropriate Create/Edit right. Plans and actuals imports require Edit and obey the same review and saved-actual locks.")
page("Reports & Excel", "Check, fix and confirm an import", "Uploading a workbook does not save its data.", "screen", shot="19-import-preview", crop=(.20,.47,.99,.99), steps=[
    ("Upload the workbook", "Choose the matching target and upload a .xlsx file of up to 5 MB."),
    ("Check the workbook", "Select Check the workbook and read the created/changed/skipped totals and row messages."),
    ("Resolve problems", "Correct errors in the original workbook and upload again. Review any replacement confirmation."),
    ("Commit deliberately", "If the check is correct, scroll to Import structure or Import values, then confirm success.")], note="Recorded actuals are skipped, including saved zero. Formula cells are rejected. A rejected row stops the import; it is not partially saved.")
page("Daily reference", "Use the notification bell", "The bell brings private review requests and approval or return updates to you.", "screen", shot="20-notifications", crop=(.67,.03,1,.95), steps=[
    ("Open the bell", "Select the top-right notification bell. Its badge shows unread updates."),
    ("Filter updates", "Use All or Unread to find the messages you need."),
    ("Open the record", "Select an item to reach the related scorecard or plans."),
    ("Keep the list current", "Mark one or all messages as read. The list refreshes while the page is visible.")], note="Receiving a message does not bypass department permissions. Current View/Review rights still determine what you can open or decide.")
page("Daily reference", "Maintain your own account", "Account settings are available to ordinary users as well as administrators.", "screen", shot="21-account-settings", crop=(.19,.09,.99,.44), steps=[
    ("Open Account", "Use your top-right account menu and select Account. Administrators may also use Users."),
    ("Review your details", "Ordinary users can see and update only their own account."),
    ("Update credentials", "Use the fields available in your account form. New passwords require at least 12 characters."),
    ("Save your changes", "Select the form's save action and confirm the success message.")], note="Department, role, active state and department access are administration controls; ordinary users cannot grant themselves those rights.")
page("Daily reference", "Use BSC on a phone", "The same permissions, formulas and protections apply on mobile.", "screen", shot="22-dashboard-mobile", steps=[
    ("Open navigation", "Use the compact menu to switch between workspaces."),
    ("Check the filters", "Department, fiscal year, period and perspective remain available on the dashboard."),
    ("Reach monthly values", "Scroll the monthly table horizontally to reach other fiscal months."),
    ("Review before saving", "Confirm the activity, month, unit and target method just as you would on a desktop.")], note="For extensive scorecard editing or Excel preparation, a larger screen makes the structure and monthly columns easier to review.")
page("Daily reference", "Your monthly operating routine", "Keep the reporting cycle consistent, complete and easy to review.", "routine")
page("Daily reference", "Resolve common problems", "Read the message, check your context, then use the right correction path.", "troubleshooting")
page("Daily reference", "The BSC vocabulary", "A glossary for everyday conversations about plans, results and performance.", "glossary")
page("Daily reference", "Keep this reference beside you", "Five checks before you save. Four questions when you read a score.", "quick")

class Document:
    def __init__(self):
        self.pdf = canvas.Canvas(str(OUT / "BSC_System_User_Manual.pdf"), pagesize=(W*72,H*72), pageCompression=1)
        self.pdf.setTitle("BSC System — Illustrated User Manual")
        self.pdf.setAuthor("BSC System")
        self.pdf.setSubject("User and administrator guides, units, cumulative targets, scoring and workflows")
        self.ppt = Presentation()
        self.ppt.slide_width, self.ppt.slide_height = Inches(W), Inches(H)
        self.ppt.core_properties.title = "BSC System — Illustrated User Manual & Training"
        self.ppt.core_properties.subject = "Department access, units, target metrics, workflows, dashboard and reporting"
        self.ppt.core_properties.author = "BSC System"
        self.slides = [self.ppt.slides.add_slide(self.ppt.slide_layouts[6]) for _ in pages]
        self.index = 0
        self.issues = []
        self.used_shots = set()
    @property
    def slide(self): return self.slides[self.index]
    def rect(self,x,y,w,h,fill=WHITE,stroke=None,r=0):
        self.pdf.setFillColor(HexColor("#"+fill))
        if stroke:self.pdf.setStrokeColor(HexColor("#"+stroke))
        if r:self.pdf.roundRect(x*72,(H-y-h)*72,w*72,h*72,r*72,fill=1,stroke=bool(stroke))
        else:self.pdf.rect(x*72,(H-y-h)*72,w*72,h*72,fill=1,stroke=bool(stroke))
        shape=self.slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE if r else MSO_SHAPE.RECTANGLE, Inches(x), Inches(y), Inches(w), Inches(h))
        shape.fill.solid();shape.fill.fore_color.rgb=RGBColor.from_string(fill)
        if stroke:shape.line.color.rgb=RGBColor.from_string(stroke);shape.line.width=Pt(.6)
        else:shape.line.fill.background()
        if r:
            shape.adjustments[0]=min(.12,r/min(w,h))
        return shape
    def circle(self,x,y,d,fill=BLUE):
        self.pdf.setFillColor(HexColor("#"+fill));self.pdf.circle((x+d/2)*72,(H-y-d/2)*72,d*36,fill=1,stroke=0)
        s=self.slide.shapes.add_shape(MSO_SHAPE.OVAL, Inches(x), Inches(y), Inches(d), Inches(d));s.fill.solid();s.fill.fore_color.rgb=RGBColor.from_string(fill);s.line.fill.background()
        return s
    def line(self,x,y,x2,y2,color=BORDER,width=1):
        self.pdf.setStrokeColor(HexColor("#"+color));self.pdf.setLineWidth(width);self.pdf.line(x*72,(H-y)*72,x2*72,(H-y2)*72)
        from pptx.enum.shapes import MSO_CONNECTOR
        s=self.slide.shapes.add_connector(MSO_CONNECTOR.STRAIGHT,Inches(x),Inches(y),Inches(x2),Inches(y2));s.line.color.rgb=RGBColor.from_string(color);s.line.width=Pt(width)
    def wrap(self,s,w,size,font):
        lines=[]
        for paragraph in str(s).split("\n"):
            if not paragraph:lines.append("");continue
            current=""
            for word in paragraph.split():
                candidate=(current+" "+word).strip()
                if current and pdfmetrics.stringWidth(candidate,font,size)>w*72:
                    lines.append(current);current=word
                else:current=candidate
            lines.append(current)
        return lines
    def text(self,s,x,y,w,size=15,color=INK,bold=False,leading=1.24,maxh=None,light=False,align="left"):
        font="UI-Bold" if bold else "UI-Light" if light else "UI"
        lines=self.wrap(s,w,size,font)
        h=len(lines)*size*leading/72
        if maxh is not None and h>maxh+.01:
            self.issues.append(f"Page {self.index+1}: text exceeds allocated height ({h:.2f}>{maxh:.2f}): {str(s)[:90]}")
        if y<7.04 and y+h>7.02+.03:
            self.issues.append(f"Page {self.index+1}: text enters footer: {str(s)[:90]}")
        self.pdf.setFillColor(HexColor("#"+color));self.pdf.setFont(font,size)
        for i,t in enumerate(lines):
            tx=x*72
            if align=="center":tx+=(w*72-pdfmetrics.stringWidth(t,font,size))/2
            elif align=="right":tx+=w*72-pdfmetrics.stringWidth(t,font,size)
            self.pdf.drawString(tx,(H-y)*72-size*.92-i*size*leading,t)
        box=self.slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h+.10))
        tf=box.text_frame;tf.clear();tf.word_wrap=False
        tf.margin_left=tf.margin_right=tf.margin_top=tf.margin_bottom=0
        tf.vertical_anchor=MSO_ANCHOR.TOP
        for i,t in enumerate(lines):
            p=tf.paragraphs[0] if i==0 else tf.add_paragraph()
            p.text=t;p.font.name="Segoe UI Light" if light else "Segoe UI";p.font.size=Pt(size);p.font.bold=bold;p.font.color.rgb=RGBColor.from_string(color)
            p.line_spacing=Pt(size*leading);p.space_before=Pt(0);p.space_after=Pt(0)
            p.alignment={"left":PP_ALIGN.LEFT,"center":PP_ALIGN.CENTER,"right":PP_ALIGN.RIGHT}[align]
        return h
    def pill(self,s,x,y,w,fill=PALE_BLUE,color=BLUE):
        shape=self.rect(x,y,w,.34,fill,r=.10);self.text(s,x+.11,y+.065,w-.22,10.5,color,bold=True)
        return shape
    def image(self,name,x,y,w,h,crop=None):
        path=SHOTS/(name+".png");self.used_shots.add(name)
        im=Image.open(path).convert("RGB")
        if crop:
            iw,ih=im.size;im=im.crop(tuple(round(v*(iw if i%2==0 else ih)) for i,v in enumerate(crop)))
        iw,ih=im.size;scale=min(w/iw,h/ih);dw,dh=iw*scale,ih*scale
        dx,dy=x+(w-dw)/2,y+(h-dh)/2
        stream=BytesIO();im.save(stream,format="PNG");stream.seek(0)
        self.pdf.drawImage(ImageReader(stream),dx*72,(H-dy-dh)*72,width=dw*72,height=dh*72)
        stream.seek(0);self.slide.shapes.add_picture(stream,Inches(dx),Inches(dy),width=Inches(dw),height=Inches(dh))
        return dx,dy,dw,dh
    def callout(self,title,body,x=.55,y=6.18,w=12.22,h=.56,color=TEAL,fill=PALE_TEAL):
        self.rect(x,y,w,h,fill,r=.10);self.rect(x,y,.04,h,color)
        self.text(title,x+.16,y+.10,w-.32,11,color,bold=True)
        if body:self.text(body,x+.16,y+.29,w-.32,11.8,INK,maxh=h-.31)
    def card(self,title,body,x,y,w,h,color=BLUE,tag=None):
        self.rect(x,y,w,h,WHITE,BORDER,r=.12)
        compact=h<1.75
        self.rect(x+.20,y+.16 if compact else y+.23,.36,.035,color)
        titleY=y+.27 if compact else y+.38
        if tag:self.pill(tag,x+.20,y+.40,min(w-.4,2.2),color=color);titleY=y+.90
        th=self.text(title,x+.23,titleY,w-.46,17 if compact else 20,INK,bold=True)
        gap=.10 if compact else .16
        self.text(body,x+.23,titleY+th+gap,w-.46,13 if compact else 15,MUTED,maxh=h-(titleY-y)-th-gap-.12)
    def step(self,n,title,body,x,y,w,color=BLUE):
        self.circle(x,y,.32,color);self.text(str(n),x,y+.045,.32,11,WHITE,bold=True,align="center")
        th=self.text(title,x+.47,y-.015,w-.47,16,INK,bold=True)
        bh=self.text(body,x+.47,y+th+.08,w-.47,13.5,MUTED)
        return max(.85,th+bh+.27)
    def table(self,headers,rows,x,y,widths,rowh=.61,size=13):
        w=sum(widths);self.rect(x,y,w,.43,NAVY,r=.06)
        offset=0
        for value,cw in zip(headers,widths):self.text(value,x+offset+.14,y+.11,cw-.28,11,WHITE,bold=True);offset+=cw
        yy=y+.43
        for ri,row in enumerate(rows):
            self.rect(x,yy,w,rowh,WHITE if ri%2==0 else "EBF0F7")
            offset=0
            for ci,(value,cw) in enumerate(zip(row,widths)):
                self.text(value,x+offset+.14,yy+.13,cw-.28,size,INK if ci==0 else MUTED,bold=ci==0,maxh=rowh-.19)
                offset+=cw
            yy+=rowh
        return yy
    def link(self,x,y,w,h,target):
        self.pdf.linkRect("",f"page-{target+1}",(x*72,(H-y-h)*72,(x+w)*72,(H-y)*72),relative=0,thickness=0)
        s=self.rect(x,y,w,h,WHITE)
        s.fill.background();s.click_action.target_slide=self.slides[target]
    def header(self,item):
        accent=CHAPTER_COLORS[item["section"]]
        self.rect(0,0,W,H,PAPER);self.rect(0,0,.13,H,accent)
        self.text("BSC  /  USER MANUAL",.55,.28,4,10,MUTED,bold=True)
        self.text(item["section"].upper(),8.3,.28,4.45,10,accent,bold=True,align="right")
        self.text(item["title"],.55,.72,12.25,29,INK,bold=True,maxh=.6)
        self.text(item["subtitle"],.57,1.28,12.1,13.5,MUTED,maxh=.47)
    def footer(self,item):
        self.line(.55,7.04,12.78,7.04)
        self.text("BSC SYSTEM  •  Illustrated guide  •  November 2026",.55,7.13,8,9,MUTED)
        self.text(f"{self.index+1:02d} / {len(pages):02d}",11.73,7.10,1.05,10,INK,bold=True,align="right")
        self.rect(.55,7.035,12.23*(self.index+1)/len(pages),.025,CHAPTER_COLORS[item["section"]])
        # Transparent internal-navigation target, placed without adding a white patch.
        self.pdf.linkRect("","page-2",(.55*72,(H-7.39)*72,5.5*72,(H-7.10)*72),thickness=0)
        s=self.slide.shapes.add_shape(MSO_SHAPE.RECTANGLE,Inches(.55),Inches(7.10),Inches(5),Inches(.28));s.fill.background();s.line.fill.background();s.click_action.target_slide=self.slides[1]
    def render(self,item):
        self.pdf.bookmarkPage(f"page-{self.index+1}")
        self.pdf.addOutlineEntry(item["title"].replace("\n"," "),f"page-{self.index+1}",level=0,closed=False)
        if item["kind"]=="cover":self.cover(item)
        else:
            self.header(item)
            getattr(self,item["kind"])(item)
            self.footer(item)
        visible_text="\n".join(shape.text for shape in self.slide.shapes if shape.has_text_frame)
        self.slide.notes_slide.notes_text_frame.text=(item["section"]+"\n"+item["title"]+"\n"+item["subtitle"]+"\n\n"+self.page_notes(item)+"\n\nSlide reference text:\n"+visible_text+"\n\nScreenshots use generated demonstration data. They illustrate the application captured in November 2026. Actual menus and actions depend on account permissions.")
        self.pdf.showPage()
    def page_notes(self,item):
        if "steps" in item:return "\n\n".join(f"{i+1}. {title}: {body}" for i,(title,body) in enumerate(item["steps"]))+"\n\n"+item.get("note","")
        return "Refer to the visible examples and explanatory labels on this slide. Figures and formulas describe the current BSC implementation; the fictional examples are for training."
    def screen(self,item):
        im=Image.open(SHOTS/(item["shot"]+".png"))
        iw,ih=im.size
        crop=item.get("crop",(0,0,1,1))
        portrait=(iw*(crop[2]-crop[0]))/(ih*(crop[3]-crop[1]))<1.38
        framew=5.28 if portrait else 8.45
        stepx=6.17 if portrait else 9.26
        stepw=6.60 if portrait else 3.50
        self.rect(.55,1.90,framew,4.43,WHITE,BORDER,r=.11)
        for i,c in enumerate(["D5616B","E4B353","5CA68B"]):self.circle(.75+i*.16,2.05,.075,c)
        self.text("APPLICATION SCREEN  /  DEMONSTRATION DATA",1.31,2.00,framew-.92,8.5 if portrait else 9,MUTED,bold=True)
        dx,dy,dw,dh=self.image(item["shot"],.68,2.29,framew-.26,3.85,item.get("crop"))
        for n,mx,my in item.get("markers",[]):
            self.circle(dx+mx*dw-.12,dy+my*dh-.12,.24,BLUE)
            self.text(str(n),dx+mx*dw-.12,dy+my*dh-.085,.24,9,WHITE,bold=True,align="center")
        y=1.99
        for i,(title,body) in enumerate(item["steps"]):y+=max(1.05 if portrait else .85,self.step(i+1,title,body,stepx,y,stepw,CHAPTER_COLORS[item["section"]]))
        self.rect(.55,6.51,12.22,.40,PALE_BLUE,r=.08)
        self.text("Tip: "+item.get("note",""),.70,6.58,11.92,11.6,INK,maxh=.33)
    def cover(self,item):
        self.rect(0,0,W,H,NAVY)
        self.rect(8.0,0,5.34,H,"162942")
        self.rect(.58,.50,.63,.63,BLUE,r=.13);self.text("B",.58,.60,.63,25,WHITE,bold=True,align="center")
        self.text("BSC SYSTEM",1.40,.64,5,14,WHITE,bold=True)
        self.text("USER MANUAL & TRAINING GUIDE",.62,1.50,7,12,"64CEE5",bold=True)
        self.text(item["title"],.58,2.06,7.42,49,WHITE,bold=True,leading=1.12)
        self.text("Plan with purpose. Report with confidence.\nUnderstand how every result becomes a score.",.63,4.17,6.72,18,"B4C6DA",leading=1.38)
        for i,word in enumerate(["STEP-BY-STEP GUIDES","REAL SCREENSHOTS","WORKED EXAMPLES"]):
            self.rect(.65,5.36+i*.36,.06,.19,"45BBD0");self.text(word,.85,5.35+i*.36,6.2,10.5,"D7E6F5",bold=True)
        self.rect(8.47,1.07,4.27,4.95,WHITE,r=.18)
        self.image("04-perspectives",8.60,1.28,4.0,4.39)
        self.text("FROM PERSPECTIVES TO ACTION",8.73,5.74,3.72,9.5,TEAL,bold=True,align="center")
        self.text("NOVEMBER 2026  /  CURRENT SYSTEM EDITION",.65,6.83,7,10,"B4C6DA",bold=True)
        self.text("For users, reviewers and administrators",8.28,6.83,4.52,11,"B4C6DA",align="right")
    def contents(self,item):
        chapters=[]
        for i,p in enumerate(pages):
            if p["section"] not in [x[0] for x in chapters]:chapters.append([p["section"],i,i])
            else:chapters[-1][2]=i
        for i,(section,start,end) in enumerate(chapters):
            col=i//4;row=i%4;x=.55+col*6.2;y=1.97+row*.87
            self.rect(x,y,5.98,.71,WHITE,BORDER,r=.10)
            self.text(f"0{i+1}",x+.19,y+.18,.48,17,CHAPTER_COLORS[section],bold=True)
            self.text(section,x+.86,y+.16,4.4,17,INK,bold=True)
            self.text(f"{start+1:02d}–{end+1:02d}",x+4.91,y+.21,.85,12,MUTED,align="right")
            self.pdf.linkRect("",f"page-{start+1}",(x*72,(H-y-.71)*72,(x+5.98)*72,(H-y)*72),thickness=0)
            box=self.slide.shapes.add_shape(MSO_SHAPE.RECTANGLE,Inches(x),Inches(y),Inches(5.98),Inches(.71));box.fill.background();box.line.fill.background();box.click_action.target_slide=self.slides[start]
        self.rect(.55,5.79,12.23,.87,NAVY,r=.10)
        self.text("QUICK PATHS",.76,5.98,2,10.5,"66CDE0",bold=True)
        self.text("Reporting staff: 12–21, 24–29   •   Reviewers: 06, 22–23   •   Administrators: 06–11, 26, 32–33",2.58,5.96,9.9,13,WHITE)
        self.text("Screenshots show fictional training records. Your available departments and buttons depend on assigned rights. Footer branding returns to Contents.",.65,6.78,12.0,10.5,MUTED)
    def hierarchy(self,item):
        levels=[("DEPARTMENT SCORECARD","Operations • FY2026/2027","One owner and reporting year"),("PERSPECTIVE","Customer","A broad strategic performance area"),("OBJECTIVE","Improve customer experience","The outcome you intend to deliver"),("ACTIVITY","Cases resolved","The measure with monthly targets and actuals")]
        for i,(tag,title,desc) in enumerate(levels):
            x=.65+i*.35;y=1.92+i*1.02;w=7.78-i*.35
            self.rect(x,y,w,.86,WHITE,BORDER,r=.10);self.rect(x,y,.06,.86,[NAVY,VIOLET,TEAL,BLUE][i])
            self.text(tag,x+.22,y+.10,w-.44,9.5,MUTED,bold=True);self.text(title,x+.22,y+.32,w-.44,19,INK,bold=True)
            self.text(desc,x+.22,y+.65,w-.44,10.5,MUTED)
        self.card("Each activity is a contract", "What will be measured?\nIn which unit?\nWhich direction is better?\nHow is progress entered?\nWho is responsible?",9.0,1.92,3.7,3.95,color=TEAL)
        self.callout("WHY THE STRUCTURE MATTERS","Plans and actuals belong to activities. Achievement rolls upward through weights; unlike units are never added together.",y=6.24,h=.60)
    def calendar(self,item):
        months=["JUL","AUG","SEP","OCT","NOV","DEC","JAN","FEB","MAR","APR","MAY","JUN"]
        for q in range(4):
            x=.57+q*3.10;self.rect(x,2.05,2.96,1.54,WHITE,BORDER,r=.12)
            self.text(f"QUARTER {q+1}",x+.2,2.25,2.55,10.5,BLUE,bold=True)
            self.text(" / ".join(months[q*3:q*3+3]),x+.2,2.65,2.55,19,INK,bold=True)
            self.text("2026" if q<2 else "2027",x+.2,3.15,2.55,12,MUTED)
        self.table(["LABEL","WHAT IT MEANS"],[["FY2026/2027","July 2026 through June 2027"],["FY2026-M3","September 2026: the third fiscal month"],["FY2026-M7","January 2027: the same fiscal year, a new calendar year"]],.57,3.97,[3.05,9.18],rowh=.54,size=14)
        self.callout("YTD STARTS IN JULY","At a January endpoint, cumulative target and actual include July through January. Totals reset for the next fiscal year.",y=6.28,h=.57)
    def permissions(self,item):
        self.table(["RIGHT","WHAT IT ALLOWS"],[["View","Read scorecards, monthly results, dashboard and reports for that department"],["Create scorecards","Create the annual scorecard for that department"],["Edit","Change editable structure/plans, validate and record new actuals"],["Delete scorecards","Delete an eligible empty draft/returned scorecard"],["Review","Approve or return submissions for that department"]],.55,1.96,[2.61,9.62],rowh=.52,size=13.5)
        for i,(title,body) in enumerate([("USER","Works with granted data rights; can maintain their own account."),("DEPARTMENT ADMIN","Also manages accounts and the profile in their home department."),("GLOBAL ADMIN","An ADMIN in Administration; manages setup and grants. Data still requires grants.")]):
            x=.55+i*4.12;self.rect(x,5.17,3.98,1.48,WHITE,BORDER,r=.10);self.text(title,x+.18,5.37,3.60,10.5,VIOLET,bold=True);self.text(body,x+.18,5.68,3.60,13,MUTED,maxh=.74)
        self.text("View is required for other rights. A parent department or senior title does not automatically grant data access.",.65,6.79,12.0,11,MUTED)
    def admin(self,item):
        for x,name,title,body,crop in [(.55,"23-departments","DEPARTMENTS","Set the name, description, parent and active state. A parent records reporting context; it does not grant rights.",(.19,.09,1,.70)),(6.75,"24-users","USERS","Create a username, initial password, role and home department. Assign department access separately.",(.19,.09,1,.70))]:
            self.rect(x,1.94,6.03,3.16,WHITE,BORDER,r=.10);self.image(name,x+.1,2.05,5.83,2.88,crop)
            self.text(title,x+.1,5.35,5.79,11,VIOLET,bold=True);self.text(body,x+.1,5.64,5.77,15,MUTED,maxh=1.0)
        self.text("Initial passwords must contain at least 12 characters. Disable departed staff. Reassignment does not automatically move or remove existing grants.",.65,6.77,12.0,11,MUTED)
    def units(self,item):
        self.table(["UNIT","USE / EXAMPLE","PERIODIC PERIOD TOTAL"],[
            ["PERCENT (%)","A rate: satisfaction, completion or variance. Enter 90 for 90%.","Arithmetic average"],
            ["COUNT","Discrete items: cases, reviews, inspections or projects.","Sum"],
            ["NUMBER","A general numeric quantity or defined measurement scale.","Sum"],
            ["MINUTE","Elapsed time expressed in minutes. 60 minutes = 1 hour.","Sum"],
            ["HOUR","Time expressed in hours, such as training or downtime.","Sum"],
            ["ETB","Ethiopian Birr. Enter the amount in Birr, using numeric cells.","Sum; money formatting"],
        ],.55,1.96,[2.14,7.20,2.89],rowh=.54,size=12.6)
        self.callout("UNIT DOES NOT CHOOSE THE TARGET METHOD","Cumulative snapshots use the endpoint. Cumulative increments are summed for every unit, including percentages.",y=5.85,h=.62,color=AMBER,fill=PALE_AMBER)
        self.text("No automatic unit or currency conversion occurs. Periodic time values are summed, not converted to a case-weighted average. Define a suitable monthly quantity. Values are non-negative and stored to four decimal places; display rounding may hide precision.",.65,6.55,12.02,11.6,MUTED,maxh=.43)
    def methods(self,item):
        data=[("PERIODIC","This month alone","Enter a standalone month's value. Selected planned months are summed, or averaged for PERCENT.","Monthly satisfaction: 86%, 88%, 84%"),("RUNNING TOTALS","Total since July","Enter target and actual snapshots since July. Scoring reads the selected period-end snapshot.","Cases to date: 80, 180, 240"),("MONTHLY INCREMENTS","New progress this month","Enter only new monthly additions. The system sums July through the selected endpoint.","New cases: 80, 100, 60")]
        for i,(tag,title,body,example) in enumerate(data):
            x=.55+i*4.12;self.rect(x,1.99,3.98,3.70,WHITE,BORDER,r=.13)
            self.pill(tag,x+.21,2.19,3.52,fill=PALE_AMBER,color=AMBER)
            self.text(title,x+.23,2.81,3.52,24,INK,bold=True,maxh=.84)
            self.text(body,x+.23,3.66,3.52,15.3,MUTED,maxh=1.08)
            self.text(example,x+.23,5.00,3.52,13,TEAL,bold=True,maxh=.42)
        self.callout("ASK WHAT THE SOURCE FIGURE REPRESENTS","A rate for the month, a total to date, or a new addition? Match the method to the source record before entering numbers.",y=6.06,h=.65,color=AMBER,fill=PALE_AMBER)
    def periodic(self,item):
        self.table(["TRAINING EXAMPLE","JUL","AUG","SEP","JUL–SEP"],[["COUNT target","100","100","100","300 (sum)"],["COUNT actual","80","100","60","240 (sum)"],["PERCENT target","90%","90%","90%","90% (average)"],["PERCENT actual","86%","88%","84%","86% (average)"]],.55,2.0,[3.42,1.50,1.50,1.50,4.31],rowh=.59,size=14)
        self.card("Count achievement", "240 ÷ 300 × 100 = 80%\nA September-only COUNT view compares 60 against 100: 60%.",.55,5.03,5.98,1.60,color=AMBER)
        self.card("Percentage achievement", "86 ÷ 90 × 100 = 95.56%\nThe selected-period rate is an arithmetic average, not a weighted rate.",6.76,5.03,6.02,1.60,color=TEAL)
    def snapshot(self,item):
        self.table(["RUNNING SNAPSHOTS","JUL","AUG","SEP"],[["YTD target","100","200","300"],["YTD actual","80","180","240"]],.55,1.97,[4.0,2.74,2.74,2.75],rowh=.72,size=17)
        self.rect(.55,4.12,7.40,2.39,NAVY,r=.13)
        self.text("SEPTEMBER PERFORMANCE",.82,4.39,6.8,11,"69D0E0",bold=True)
        self.text("240 ÷ 300 × 100 = 80%",.82,4.88,6.8,30,WHITE,bold=True)
        self.text("Use the endpoint snapshot. Do not add 80 + 180 + 240.",.82,5.70,6.80,15,"B8CBDE",maxh=.48)
        self.text("WHEN TO USE IT",8.40,4.16,4.14,11,AMBER,bold=True)
        self.text("Your source already reports a total achieved since July.\n\nA September Month, Q1 or YTD filter uses that same September endpoint.",8.40,4.56,4.10,15,MUTED,maxh=1.80)
        self.text("A missing September snapshot cannot reuse August's total. Baseline is reference information; it is not added to YTD actual.",.65,6.74,12,11,MUTED)
    def delta(self,item):
        self.table(["MONTHLY INCREMENTS","JUL","AUG","SEP","YTD THROUGH SEP"],[["New target","100","100","100","300"],["New actual","80","100","60","240"]],.55,1.97,[3.47,1.55,1.55,1.55,4.11],rowh=.72,size=17)
        self.rect(.55,4.12,7.40,2.39,NAVY,r=.13)
        self.text("SEPTEMBER PERFORMANCE",.82,4.39,6.8,11,"69D0E0",bold=True)
        self.text("(80 + 100 + 60) ÷ 300 = 80%",.82,4.88,6.8,26,WHITE,bold=True)
        self.text("Enter the additions. The system creates the running total.",.82,5.70,6.80,15,"B8CBDE",maxh=.48)
        self.text("CHECK COMPLETENESS",8.40,4.16,4.14,11,AMBER,bold=True)
        self.text("Every positive planned increment needs an actual through the endpoint.\n\nIf August's required actual is blank, the series earns no credit.",8.40,4.56,4.10,15,MUTED,maxh=1.80)
        self.text("Percentage increments are also summed. Use percentage-point progress only when the metric is defined that way; ordinary monthly rates usually belong in Periodic.",.65,6.74,12,11,MUTED)
    def initialize(self,item):
        self.table(["METHOD / UNIT","ANNUAL TARGET","INITIAL MONTHLY PLAN"],[["Periodic • PERCENT","90%","90% in every month"],["Periodic • other units","1,200","100 in each of 12 months"],["Running YTD totals","1,200","100, 200, 300 … ending at 1,200 in June"],["Monthly increments","1,200","100 + 100 + … = 1,200"]],.55,2.0,[4.19,2.61,5.43],rowh=.68,size=14)
        self.card("Conserve the annual target", "Rounding remainders are spread across months. For an annual total of 1, plans use 0.0833 and 0.0834 and add to exactly 1.",.55,5.19,5.99,1.52,color=AMBER)
        self.card("Keep target and baseline separate", "Annual target describes the intended result. Baseline records the starting point; it does not automatically alter performance.",6.75,5.19,6.03,1.52,color=TEAL)
    def precision(self,item):
        self.table(["ENTRY / RESULT", "HOW THE SYSTEM HANDLES IT"], [["79.9999 against a target of 100", "Below 80%: Red, even if display rounding shows 80%"], ["80.0000 against a target of 100", "Exactly 80%: Yellow"], ["An entry of 79.99995", "Rejected: reduce the entry to at most 4 decimal places"], ["A large monetary value", "Preserved exactly, up to 99,999,999,999,999.9999"]],.55,2.0,[4.19,8.04],rowh=.68,size=14)
        self.card("Read rounded displays correctly", "Tables and charts may display fewer decimals. Scoring uses the full values before display rounding, so a rounded label does not change the status.",.55,5.19,5.99,1.52,color=AMBER)
        self.card("Keep Excel from rounding your source", "For more than 15 significant digits, set the cell format to Text before typing. Templates preserve these large values as text. Use at most 4 decimals.",6.75,5.19,6.03,1.52,color=TEAL)
    def achievement(self,item):
        for x,title,formula,body,c in [(.55,"Higher is better","Actual ÷ Plan × 100","Output, revenue, completion\nPlan 40; actual 36 → 90%\nPlan 40; actual 48 → raw 120%, reported 100%",BLUE),(6.75,"Lower is better","Plan ÷ Actual × 100","Cost, waste, downtime\nPlan 10; actual 12 → 83.33%\nPlan 10; actual 8 → raw 125%, reported 100%",TEAL)]:
            self.rect(x,1.97,6.03,3.46,WHITE,BORDER,r=.12);self.text(title,x+.25,2.23,5.53,23,INK,bold=True)
            self.rect(x+.25,2.92,5.53,.77,PALE_BLUE if c==BLUE else PALE_TEAL,r=.08);self.text(formula,x+.42,3.09,5.15,23,c,bold=True)
            self.text(body,x+.25,4.05,5.48,15,MUTED,leading=1.45,maxh=1.05)
        for x,label,body,c in [(.55,"ON TRACK / GREEN","100%",GREEN),(3.67,"WATCH / YELLOW","80% to below 100%",AMBER),(6.79,"BEHIND / RED","Below 80%",RED),(9.91,"NO PLAN","No positive scoring plan",MUTED)]:
            self.rect(x,5.70,2.87,.91,WHITE,BORDER,r=.08);self.text(label,x+.14,5.87,2.59,9.5,c,bold=True);self.text(body,x+.14,6.17,2.59,12,INK)
        self.text("A verified zero actual meets a positive lower-is-better plan. A missing actual never receives that credit. Raw achievement is available in reports where selected.",.65,6.76,12,10.6,MUTED)
    def weights(self,item):
        self.rect(.55,1.99,7.68,2.47,NAVY,r=.13);self.text("ACTIVITY EXAMPLE",.82,2.24,7.1,11,"69D0E0",bold=True)
        self.text("90% achievement × 25% weight",.82,2.79,7.10,27,WHITE,bold=True)
        self.text("= 22.5 weighted points",.82,3.45,7.10,26,"69D0E0",bold=True)
        self.text("ROLL UP THROUGH PARENTS",8.68,2.03,4.08,11,AMBER,bold=True)
        self.text("Activities contribute to an objective.\nObjectives contribute to a perspective.\nPerspectives contribute to the scorecard.",8.68,2.50,4.06,17,INK,leading=1.42,maxh=1.80)
        self.table(["RULE","PRACTICAL CONSEQUENCE"],[["Every sibling group totals 100%","25% is an activity's share within its objective, not automatically 25% of the scorecard."],["No-plan items are excluded","The remaining planned sibling weights are renormalized at that level."],["Missing required actuals score zero","A planned item stays in the score calculation and receives no credit until complete."]],.55,4.83,[3.27,8.96],rowh=.59,size=12.7)
    def missing(self,item):
        cards=[("BLANK ACTUAL","No verified result stored","A planned activity with a missing required actual receives zero achievement and weighted credit.",PALE_BLUE,BLUE),("SAVED ZERO","A reported result of 0","Zero is real data and locks after saving. It scores zero for higher-is-better, or 100% for a positive lower-is-better plan.",PALE_AMBER,AMBER),("NO PLAN","No positive scoring target","The activity has no comparable achievement. It is excluded from its parent's performance aggregation.",PALE_TEAL,TEAL)]
        for i,(tag,title,body,fill,c) in enumerate(cards):
            x=.55+i*4.12;self.rect(x,1.99,3.98,3.71,WHITE,BORDER,r=.12);self.pill(tag,x+.20,2.20,3.57,fill,c)
            self.text(title,x+.23,2.85,3.51,23,INK,bold=True,maxh=.95);self.text(body,x+.23,4.0,3.50,15,MUTED,maxh=1.39)
        self.callout("COMPLETENESS DEPENDS ON THE METHOD","Periodic: planned scoring months. Running totals: the endpoint. Increments: all positive planned increments from July through the endpoint.",y=6.10,h=.66,color=AMBER,fill=PALE_AMBER)
    def rollup(self,item):
        self.table(["LEVEL","WORKED CALCULATION","RESULT"],[
            ["Activities → objective A","90% × 25% + 100% × 75%","97.5 points"],
            ["Objective A → perspective","97.5% × 40% objective weight","39 points"],
            ["Objective B → perspective","80% × 60% objective weight","48 points"],
            ["Customer perspective","39 + 48","87% achievement"],
            ["Customer → scorecard","87% × 30% perspective weight","26.1 points"],
        ],.55,1.97,[3.30,6.05,2.88],rowh=.55,size=13.2)
        self.rect(.55,5.37,12.23,1.23,NAVY,r=.12)
        self.text("SCORECARD TOTAL",.80,5.58,3.00,11,"69D0E0",bold=True)
        self.text("Financial 36 + Customer 26.1 + Internal 20 + Learning 8 = 90.1%",.80,5.98,11.72,19,WHITE,bold=True)
        self.text("The other perspective examples are 90% × 40%, 100% × 20%, and 80% × 10%. Perspective weights total 100%. No-plan children are excluded and planned weights renormalized at each immediate level.",.65,6.62,12,11,MUTED,maxh=.43)
    def workflow(self,item):
        states=[("DRAFT","Editable; build and save",MUTED),("SUBMITTED","Frozen; awaiting decision",AMBER),("APPROVED","Ready; remains locked",GREEN),("RETURNED","Revise and submit again",RED)]
        for i,(title,body,c) in enumerate(states):
            x=.55+i*3.12;self.rect(x,2.0,2.87,1.55,WHITE,BORDER,r=.12);self.text(title,x+.18,2.25,2.50,12,c,bold=True);self.text(body,x+.18,2.77,2.49,16,INK,maxh=.58)
            if i<3:self.text("→",x+2.94,2.62,.20,16,MUTED)
        self.card("Track 1: scorecard structure", "Build perspectives, objectives and activities. Verify weights. Explicitly submit the structure, then obtain approval.",.55,3.99,5.99,2.20,color=BLUE)
        self.card("Track 2: monthly plans", "Initialize and edit draft plans. Save and preview them. Once the structure is approved, submit the plans for their own approval.",6.75,3.99,6.03,2.20,color=TEAL)
        self.text("The reviewer is assigned through department View + Review grants. Review history records each transition. Reopening requires a global administrator with Edit access and is audited.",.65,6.49,12.0,12,MUTED,maxh=.45)
    def corrections(self,item):
        self.table(["ACTION","ORDINARY USER / DEPARTMENT ADMIN","GLOBAL ADMIN WITH EDIT"],[["Enter a new actual","Allowed with Edit access","Allowed"],["Replace a recorded actual","Not permitted, including saved 0","Explicit correction; previous/new values audited"],["Edit submitted/approved plans","Locked","Reopen through the audited workflow first"],["Import over a recorded actual","Skipped; never overwritten","Also skipped by Excel import"]],.55,1.98,[3.39,4.52,4.32],rowh=.69,size=13)
        self.rect(.55,5.44,12.23,1.18,PALE_AMBER,r=.10)
        self.text("IF YOU DISCOVER AN ERROR",.77,5.63,11.80,11,AMBER,bold=True)
        self.text("Give the administrator the department, scorecard year, activity, month, correct value and supporting evidence. A global administrator with Edit access makes the correction. Do not create duplicate activities or shift the figure into another month.",.77,5.98,11.79,14,INK,maxh=.55)
    def pie(self,item):
        self.rect(.55,1.97,5.73,4.77,WHITE,BORDER,r=.12);self.image("04-perspectives",.70,2.12,5.42,4.46)
        self.text("CHOOSE WHAT THE SLICES REPRESENT",6.70,1.99,5.91,11,TEAL,bold=True)
        self.table(["SLICE SIZE","MEANING"],[["Earned score contribution","Weighted points earned by each planned perspective"],["Planned activities","Share of activities carrying a plan in this selection"],["Assigned weights","Share of assigned perspective weights"]],6.70,2.37,[2.43,3.65],rowh=.76,size=12.5)
        self.text("Example from this screen",6.75,5.28,5.86,18,INK,bold=True)
        self.text("Financial earns 28.2 points of a 90.7-point score: about 31.1% of the pie. Its own achievement is 94.0%. Those percentages have different denominators.",6.75,5.79,5.86,14.5,MUTED,maxh=.87)
    def exports(self,item):
        for i,(tag,title,body,c) in enumerate([("CSV","Analyze in a spreadsheet","Use Export data → CSV. Inspect period, columns and filters, then open the file in spreadsheet software.",BLUE),("PDF","Share a formatted report","Use Export data → PDF. Keep the scope and period visible when distributing the landscape report.",VIOLET),("PRINT VIEW","Print or save from the browser","Use Print view, check preview, then select paper size, orientation and your printer or PDF destination.",TEAL)]):
            x=.55+i*4.12;self.rect(x,1.98,3.98,3.62,WHITE,BORDER,r=.12);self.pill(tag,x+.21,2.20,3.52,color=c)
            self.text(title,x+.23,2.89,3.52,23,INK,bold=True,maxh=.94);self.text(body,x+.23,4.08,3.52,15,MUTED,maxh=1.06)
        self.callout("BEFORE YOU SHARE","Check department/scorecard scope, fiscal period, filters, detail level, selected columns and generation time. A filtered report is a selected view, not a new scorecard.",y=6.01,h=.69,color=VIOLET,fill="F0ECFC")
    def notifications(self,item):
        self.rect(.55,1.94,7.64,4.76,WHITE,BORDER,r=.12)
        self.image("20-notifications",.69,2.09,7.34,4.46,crop=(.57,0,1,1))
        for i,(title,body) in enumerate([("Notification bell","Read All or Unread updates. Open an item to reach its record; mark one or all as read."),("Your account","Open your account settings under Users to update the fields available to you. Ordinary users see only their own account."),("Mobile use","Use the compact navigation menu, check the active filters, and scroll monthly tables horizontally to reach other months.")]):
            yy=1.98+i*1.52;self.text(title,8.63,yy,4.09,19,INK,bold=True);self.text(body,8.63,yy+.46,4.08,14.5,MUTED,maxh=.86)
    def routine(self,item):
        routines=[("1","Confirm the reporting context","Choose the department, fiscal year, month and intended target method."),("2","Verify the source figures","Use final evidence. Check unit, direction, decimal precision and whether the source is monthly or YTD."),("3","Enter and inspect","Use the Actual row. Preview the period and investigate blanks, zero values and unexpected scores."),("4","Save and confirm","Select Save actuals; wait for success and verify that the intended cells were recorded."),("5","Review and share","Read coverage, attention items, review requests and reports. Export with filters visible.")]
        y=1.98
        for n,title,body in routines:
            self.rect(.55,y,12.23,.78,WHITE,BORDER,r=.09);self.circle(.76,y+.21,.34,BLUE);self.text(n,.76,y+.26,.34,11,WHITE,bold=True,align="center")
            self.text(title,1.31,y+.13,3.50,16,INK,bold=True);self.text(body,4.95,y+.16,7.55,13.5,MUTED,maxh=.50);y+=.89
        self.text("At fiscal year end, retain the scorecard and operational history. Create the next year's scorecard rather than deleting or repurposing the old one.",.65,6.68,12.0,11,MUTED)
    def troubleshooting(self,item):
        self.table(["WHAT YOU SEE","CHECK / ACTION"],[["Department is missing","Ask the global administrator to check View access and whether the department is active."],["A field is read-only","Check Edit rights, submission/approval locks, and whether that actual is already recorded."],["Actuals coverage is incomplete","Enter verified required actuals. For deltas, inspect earlier fiscal months too."],["No plan / unavailable score","Check positive target values, chosen period and whether the scorecard is fully weighted."],["YTD result looks too large","Confirm you did not enter running totals into an increments activity, or add snapshots together."],["Target method cannot change","Monthly data already exists. Resolve the metric definition before creating a fresh activity or new year's scorecard."],["Import fails","Read sheet/row/column messages, preserve workbook context and IDs, fix errors and recheck."],["Saved actual is wrong","Escalate with evidence for an audited global-administrator correction."]],.55,1.98,[3.21,9.02],rowh=.55,size=12.6)
    def glossary(self,item):
        left=[("Perspective","A broad strategic performance area."),("Objective","An intended outcome within a perspective."),("Activity","A measure that receives plans and actuals."),("Plan / target","The expected result in the selected measurement context."),("Actual","The verified result achieved."),("Baseline","The reference starting value; not automatically added to results."),("Target metric method","How monthly values represent progress: periodic, snapshot or increments.")]
        right=[("Fiscal year / YTD","July–June / July through the chosen endpoint."),("Measurement direction","Whether higher or lower actual values are better."),("Weight","Importance within the item's immediate parent."),("Achievement","Actual-versus-plan performance, adjusted for direction and capped at 100%."),("Weighted score","Reported achievement multiplied by the item's weight."),("Validation / approval","Structure check / recorded review decision. They are separate actions."),("Grant / audit trail","A permission for one department / recorded history of privileged changes.")]
        for x,rows in [(.55,left),(6.75,right)]:
            y=1.96
            for term,meaning in rows:
                self.text(term,x+.05,y,5.92,14.2,INK,bold=True);self.text(meaning,x+.05,y+.29,5.93,12.6,MUTED,maxh=.45);self.line(x+.05,y+.67,x+5.97,y+.67);y+=.71
    def quick(self,item):
        self.rect(.55,1.98,6.0,3.56,NAVY,r=.12)
        self.text("BEFORE YOU SAVE",.83,2.24,5.46,12,"6CD3E1",bold=True)
        for i,t in enumerate(["Correct department and fiscal year","Correct activity and month","Correct unit and target metric method","Verified value; blank is different from 0","Preview checked; success confirmed"]):
            self.circle(.84,2.84+i*.43,.10,"6CD3E1");self.text(t,1.07,2.77+i*.43,5.12,16,WHITE)
        self.rect(6.78,1.98,6.0,3.56,WHITE,BORDER,r=.12)
        self.text("WHEN YOU READ A SCORE",7.06,2.24,5.46,12,TEAL,bold=True)
        for i,t in enumerate(["Which department, perspective and period?","What unit, direction and entry method?","Are targets positive and actuals complete?","Am I reading achievement, points or pie share?"]):
            self.circle(7.07,2.84+i*.54,.10,TEAL);self.text(t,7.30,2.77+i*.54,5.09,16,INK)
        self.rect(.55,5.94,12.23,.82,PALE_BLUE,r=.10)
        self.text("YOUR THREE ENTRY RULES",.77,6.10,3.03,11,BLUE,bold=True)
        self.text("Periodic = this month     •     Running totals = since July     •     Increments = new this month",3.90,6.12,8.60,14,INK,bold=True)
    def save(self):
        if self.issues:raise RuntimeError("Layout issues:\n"+"\n".join(self.issues))
        self.pdf.save();self.ppt.save(OUT/"BSC_System_User_Manual_Training_2026.pptx")
        report={"pageCount":len(pages),"slideCount":len(self.slides),"screenshotsUsed":sorted(self.used_shots),"textIsEditable":True,"pdfTextIsSearchable":True,"pageTitles":[p["title"].replace("\n"," ") for p in pages]}
        (OUT/"build-manifest.json").write_text(json.dumps(report,indent=2)+"\n",encoding="utf-8")
        (OUT/"manual-outline.md").write_text("# Illustrated manual outline\n\n"+"\n".join(f"{i+1:02d}. **{p['title'].replace(chr(10),' ')}** — {p['subtitle']}" for i,p in enumerate(pages))+"\n",encoding="utf-8")

def verify_and_preview():
    import pymupdf
    doc=pymupdf.open(OUT/"BSC_System_User_Manual.pdf")
    if len(doc)!=len(pages):raise RuntimeError("PDF page count differs from source")
    for i,p in enumerate(pages):
        text=doc[i].get_text()
        expected=p["title"].replace("\n"," ")
        if not all(word in text for word in expected.split()):raise RuntimeError(f"Missing title text on PDF page {i+1}")
        if not doc[i].get_images():
            if p["kind"]=="screen":raise RuntimeError(f"Missing screenshot on PDF page {i+1}")
    preview=OUT/"previews";preview.mkdir(exist_ok=True)
    thumbs=[]
    for i in range(len(doc)):
        pix=doc[i].get_pixmap(matrix=pymupdf.Matrix(.55,.55),alpha=False)
        thumb=Image.open(BytesIO(pix.tobytes("png"))).convert("RGB")
        tile=Image.new("RGB",(548,332),"#DCE4EF");thumb.thumbnail((532,299));tile.paste(thumb,((548-thumb.width)//2,8))
        draw=ImageDraw.Draw(tile);draw.text((12,312),f"{i+1:02d}  {pages[i]['title'].replace(chr(10),' ')}",fill="#15233C")
        thumbs.append(tile)
    for group in range(math.ceil(len(thumbs)/12)):
        items=thumbs[group*12:(group+1)*12];sheet=Image.new("RGB",(548*3,332*math.ceil(len(items)/3)),"#DCE4EF")
        for j,im in enumerate(items):sheet.paste(im,((j%3)*548,(j//3)*332))
        sheet.save(preview/f"contact-sheet-{group+1}.jpg",quality=91)
    for index in [i for i,p in enumerate(pages) if p["kind"] in {"cover","units","snapshot","delta","weights","rollup","pie","initialize","precision"} or p["title"] in {"Assign department access","Configure each activity","Focus your dashboard","Check, fix and confirm an import"}]:
        doc[index].get_pixmap(matrix=pymupdf.Matrix(1.45,1.45),alpha=False).save(preview/f"page-{index+1:02d}.png")
    doc.close()
    print(f"Verified {len(pages)} PDF pages and {len(pages)} editable PowerPoint slides; generated previews.")

if __name__=="__main__":
    doc=Document()
    for i,item in enumerate(pages):doc.index=i;doc.render(item)
    doc.save()
    verify_and_preview()
    print("Created docs/manual/BSC_System_User_Manual.pdf")
    print("Created docs/manual/BSC_System_User_Manual_Training_2026.pptx")
