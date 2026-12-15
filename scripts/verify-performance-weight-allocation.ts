import assert from "node:assert/strict";

import {
  calculatePerformanceWeightAllocation,
  explainActivityWeightAllocation,
  usesRunningLevelAllocation,
  type PerformanceWeightPeriod,
} from "../src/lib/performance-weight-allocation";
import {
  effectiveAnnualWeight,
  rollUpPerformanceWeightAllocations,
} from "../src/lib/performance-weight-rollup";

type AllocationInput = Parameters<typeof calculatePerformanceWeightAllocation>[0];
type ExpectedPeriod = Partial<PerformanceWeightPeriod>;

function checkPeriod(
  actual: PerformanceWeightPeriod,
  expected: ExpectedPeriod,
  label: string,
) {
  for (const key of Object.keys(expected) as (keyof ExpectedPeriod)[]) {
    assert.equal(actual[key], expected[key], `${label} ${key}`);
  }
}

const periodic = {
  annualWeight: 24,
  annualTarget: "1200",
  mode: "PERIODIC",
  unit: "COUNT",
  direction: "HIGHER_IS_BETTER",
  plans: ["100", "300", null, "200", "600"],
  actuals: ["80", "330", "2000", "100", "600"],
  startMonthIndex: 1,
  endMonthIndex: 3,
} as const satisfies AllocationInput;

const salvage = {
  annualWeight: 20,
  annualTarget: "5000000",
  mode: "CUMULATIVE_YTD",
  unit: "ETB",
  direction: "HIGHER_IS_BETTER",
  plans: ["500000", "1000000", "1500000", "2500000"],
  actuals: ["400000", "800000", "1200000", "2000000"],
  startMonthIndex: 2,
  endMonthIndex: 3,
} as const satisfies AllocationInput;

const increments = {
  ...salvage,
  mode: "CUMULATIVE_DELTA",
  plans: ["500000", "500000", "500000", "1000000"],
  actuals: ["400000", "400000", "400000", "800000"],
} as const satisfies AllocationInput;

const salvageExpected = {
  monthly: [
    { target: "500000", actual: "400000", allocatedWeight: "2", score: "1.6" },
    { target: "1000000", actual: "800000", allocatedWeight: "4", score: "3.2" },
  ],
  range: { target: "1500000", actual: "1200000", allocatedWeight: "6", score: "4.8" },
  asOf: { target: "2500000", actual: "2000000", allocatedWeight: "10", achievement: "80", score: "8" },
} satisfies {
  monthly: ExpectedPeriod[];
  range: ExpectedPeriod;
  asOf: ExpectedPeriod;
};

const scenarios: {
  label: string;
  input: AllocationInput;
  monthly?: ExpectedPeriod[];
  range?: ExpectedPeriod;
  asOf?: ExpectedPeriod;
}[] = [
  {
    label: "Cumulative running totals reproduce the salvage example",
    input: salvage,
    ...salvageExpected,
  },
  {
    label: "Cumulative monthly increments reproduce the salvage example",
    input: increments,
    ...salvageExpected,
  },
  ...(["COUNT", "ETB", "NUMBER", "MINUTE", "HOUR"] as const).map((unit) => ({
    label: `Periodic ${unit} uses the phased sum and actuals from positively planned months`,
    input: { ...periodic, unit },
    monthly: [
      { allocatedWeight: "6", achievement: "100", score: "6" },
      { allocatedWeight: "0", achievement: null, score: null },
      { allocatedWeight: "4", achievement: "50", score: "2" },
    ],
    range: { target: "500", actual: "430", allocatedWeight: "10", achievement: "80", score: "8" },
    asOf: { target: "600", actual: "510", allocatedWeight: "12", achievement: "80", score: "9.6" },
  })),
  {
    label: "Periodic percentages allocate by planned proportions and report averages",
    input: {
      ...periodic,
      annualWeight: "45",
      annualTarget: "75",
      unit: "PERCENT",
      plans: ["50", "75", "100", null],
      actuals: ["40", "60", "80", "99"],
    },
    monthly: [
      { allocatedWeight: "15", score: "12" },
      { allocatedWeight: "20", score: "16" },
      { allocatedWeight: "0", score: null },
    ],
    range: { target: "87.5", actual: "70", allocatedWeight: "35", score: "28" },
    asOf: { target: "75", actual: "60", allocatedWeight: "45", achievement: "80", score: "36" },
  },
  {
    label: "Equal annual percentage targets distribute one twelfth per planned month",
    input: {
      ...periodic,
      annualWeight: 48,
      annualTarget: "75",
      unit: "PERCENT",
      plans: Array<string>(12).fill("75"),
      actuals: Array<string>(12).fill("37.5"),
      startMonthIndex: 5,
      endMonthIndex: 5,
    },
    monthly: [{ target: "75", actual: "37.5", allocatedWeight: "4", score: "2" }],
    asOf: { allocatedWeight: "24", achievement: "50", score: "12" },
  },
  {
    label: "Cumulative percentages still use increments, including actuals in blank plan months",
    input: {
      ...increments,
      annualWeight: 40,
      annualTarget: "100",
      unit: "PERCENT",
      plans: ["20", null, "30"],
      actuals: ["15", "10", "20"],
      startMonthIndex: 1,
      endMonthIndex: 2,
    },
    monthly: [{ allocatedWeight: "0", score: null }, { allocatedWeight: "12", score: "8" }],
    range: { target: "30", actual: "30", allocatedWeight: "12", score: "12" },
    asOf: { target: "50", actual: "45", allocatedWeight: "20", achievement: "90", score: "18" },
  },
  {
    label: "Lower-is-better achievement uses the reverse ratio and recognizes recorded zero",
    input: {
      ...periodic,
      annualWeight: 40,
      annualTarget: "100",
      unit: "HOUR",
      direction: "LOWER_IS_BETTER",
      plans: ["20", "30", "50"],
      actuals: ["40", "0", "50"],
      startMonthIndex: 0,
      endMonthIndex: 2,
    },
    monthly: [
      { allocatedWeight: "8", achievement: "50", score: "4" },
      { actual: "0", allocatedWeight: "12", achievement: "100", score: "12" },
      { allocatedWeight: "20", score: "20" },
    ],
    range: { target: "100", actual: "90", allocatedWeight: "40", achievement: "90", score: "36" },
  },
  {
    label: "Periodic overachievement cannot offset another month's shortfall",
    input: {
      ...periodic,
      annualWeight: 40,
      annualTarget: "100",
      plans: ["25", "75"],
      actuals: ["50", "50"],
      startMonthIndex: 0,
      endMonthIndex: 1,
    },
    monthly: [{ allocatedWeight: "10", score: "10" }, { allocatedWeight: "30", score: "20" }],
    range: { target: "100", actual: "100", allocatedWeight: "40", achievement: "75", score: "30" },
    asOf: { allocatedWeight: "40", achievement: "75", score: "30" },
  },
  {
    label: "A missing earlier increment holds back the as-of score independently of the selected range",
    input: { ...increments, actuals: ["400000", null, "400000", "800000"] },
    range: { score: "4.8" },
    asOf: { actual: null, allocatedWeight: "10", score: null, issue: "A required actual is missing." },
  },
  {
    label: "Missing periodic actual stays distinct from a saved zero and keeps the allocation visible",
    input: { ...periodic, actuals: ["80", null, "2000", "0", "600"] },
    monthly: [
      { allocatedWeight: "6", score: null, issue: "A required actual is missing." },
      { allocatedWeight: "0" },
      { actual: "0", allocatedWeight: "4", achievement: "0", score: "0" },
    ],
    range: { target: "500", actual: null, allocatedWeight: "10", score: null },
  },
  {
    label: "Blank yearly schedule differs from an explicit zero target",
    input: { ...periodic, plans: [], actuals: ["0"] },
    range: { target: null, allocatedWeight: null, score: null, issue: "A required target is missing." },
  },
  {
    label: "A recorded zero percentage target is planned at zero and allocates zero",
    input: { ...periodic, unit: "PERCENT", plans: [null, "0"], actuals: [null, "0"] },
    range: { target: "0", allocatedWeight: "0", achievement: null, score: null, issue: "No target scheduled for this period." },
  },
  {
    label: "A running snapshot cannot replace a missing opening boundary",
    input: { ...salvage, plans: ["500000", null, "1500000", "2500000"] },
    monthly: [{ allocatedWeight: null }, { allocatedWeight: "4" }],
    range: { allocatedWeight: null, issue: "A required target is missing." },
    asOf: { allocatedWeight: "10", score: "8" },
  },
  {
    label: "Declining saved running targets form a level series across unentered months",
    input: {
      ...salvage,
      plans: ["20", "40", null, "20"],
      actuals: ["20", "50", null, "10"],
    },
    monthly: [
      { allocatedWeight: "0", score: null },
      { target: "20", actual: "10", allocatedWeight: "5", achievement: "50", score: "2.5" },
    ],
    range: { target: "20", actual: "10", allocatedWeight: "5", score: "2.5" },
    asOf: { allocatedWeight: "20", achievement: "50", score: "10" },
  },
  {
    label: "Declining running actuals use closing achievement on a rising accumulated target",
    input: { ...salvage, actuals: ["400000", "800000", "2000000", "1500000"] },
    monthly: [
      { allocatedWeight: "2", score: "2" },
      {
        target: "2500000",
        actual: "1500000",
        allocatedWeight: "4",
        achievement: "60",
        score: "2.4",
        issue: "The running actual decreased. Achievement uses the closing running target and actual.",
      },
    ],
    asOf: { allocatedWeight: "10", score: "6" },
  },
  {
    label: "Running percentage levels allocate their full weight with a zero annual reference",
    input: {
      ...salvage,
      annualWeight: 60,
      annualTarget: "0",
      unit: "PERCENT",
      plans: ["25", "50", "75"],
      actuals: ["20", null, "60"],
      startMonthIndex: 1,
      endMonthIndex: 2,
    },
    monthly: [
      { target: "50", allocatedWeight: "20", score: null },
      { target: "75", actual: "60", allocatedWeight: "30", achievement: "80", score: "24" },
    ],
    range: { target: "75", actual: "60", allocatedWeight: "50", achievement: "80", score: "40" },
    asOf: { allocatedWeight: "60", score: "48" },
  },
  {
    label: "Running levels require the last positive planned month's actual",
    input: {
      ...salvage,
      plans: ["10", "5", "0"],
      actuals: ["8", null, "3"],
      startMonthIndex: 0,
      endMonthIndex: 2,
    },
    asOf: { target: "5", actual: null, allocatedWeight: "20", score: null, knownScore: undefined },
  },
  {
    label: "Stored zero running levels are a known zero allocation",
    input: { ...salvage, unit: "PERCENT", annualTarget: "0", plans: [null, "0"] },
    range: { target: "0", allocatedWeight: "0", score: null },
  },
  {
    label: "A fully unentered running level schedule is unavailable",
    input: { ...salvage, unit: "PERCENT", annualTarget: "0", plans: [] },
    range: { target: null, allocatedWeight: null, score: null },
  },
  {
    label: "Year-end restores the full allocation and caps a higher-is-better result",
    input: {
      ...salvage,
      plans: [...salvage.plans, ...Array<null>(7).fill(null), "5000000"],
      actuals: [...salvage.actuals, ...Array<null>(7).fill(null), "6000000"],
      startMonthIndex: 0,
      endMonthIndex: 11,
    },
    asOf: { allocatedWeight: "20", achievement: "100", score: "20" },
  },
  {
    label: "Phased targets above annual budget stay flagged with missing actuals",
    input: { ...periodic, annualWeight: 20, annualTarget: "100", plans: ["40", "80"], actuals: ["40"], endMonthIndex: 1 },
    monthly: [{ allocatedWeight: "16", score: null, overAnnualTarget: true }],
    asOf: {
      allocatedWeight: "24",
      score: null,
      knownScore: "8",
      overAnnualTarget: true,
      issue: "A required actual is missing. The phased target through this month exceeds the annual target.",
    },
  },
  {
    label: "One recorded zero supplies a known subtotal when another periodic actual is missing",
    input: { ...periodic, plans: ["100", "300"], actuals: ["0", null], startMonthIndex: 0, endMonthIndex: 1 },
    range: { actual: null, allocatedWeight: "8", achievement: null, score: null, knownScore: "0" },
  },
  {
    label: "No recorded monthly actuals leaves the periodic subtotal unavailable",
    input: { ...periodic, plans: ["100", "300"], actuals: [], startMonthIndex: 0, endMonthIndex: 1 },
    range: { actual: null, allocatedWeight: "8", score: null, knownScore: undefined },
  },
  {
    label: "Recurring prior lower-is-better earnings do not affect exact full credit in a later month",
    input: {
      ...periodic,
      annualWeight: 100,
      annualTarget: "1000",
      direction: "LOWER_IS_BETTER",
      plans: ["2", "1"],
      actuals: ["19", "0"],
      endMonthIndex: 1,
    },
    monthly: [{ allocatedWeight: "0.1", achievement: "100", score: "0.1" }],
    range: { allocatedWeight: "0.1", achievement: "100", score: "0.1" },
  },
  {
    label: "Percentage target mismatch compares the phased sum with the annual average basis",
    input: { ...periodic, unit: "PERCENT", annualWeight: 20, annualTarget: "50", plans: ["50", "100"], actuals: ["50", "100"], endMonthIndex: 1 },
    range: { target: "100", allocatedWeight: "20", score: "20", overAnnualTarget: true },
    asOf: { target: "75", allocatedWeight: "30", score: "30", overAnnualTarget: true },
  },
  {
    label: "Recorded zero actual earns full lower-is-better credit for cumulative plans",
    input: { ...salvage, direction: "LOWER_IS_BETTER", actuals: ["0"], startMonthIndex: 0, endMonthIndex: 0 },
    asOf: { allocatedWeight: "2", achievement: "100", score: "2" },
  },
  {
    label: "A sub-cent phased target survives an annual target beyond binary decimal precision",
    input: {
      ...periodic,
      annualWeight: "12.345678901234",
      annualTarget: "10000000000000.0000",
      plans: ["9999999999999.9999", "0.0001"],
      actuals: ["9999999999999.9999", "0.0001"],
      endMonthIndex: 1,
    },
    range: { target: "0.0001", actual: "0.0001", allocatedWeight: "0.00000000000000012345678901234", score: "0.00000000000000012345678901234" },
    asOf: { allocatedWeight: "12.345678901234", score: "12.345678901234" },
  },
];

for (const { label, input, monthly, range, asOf } of scenarios) {
  const result = calculatePerformanceWeightAllocation(input);
  assert.equal(result.monthly.length, input.endMonthIndex - input.startMonthIndex + 1, label);
  monthly?.forEach((expected, index) => checkPeriod(result.monthly[index], expected, `${label} month ${index + 1}`));
  if (range) checkPeriod(result.range, range, `${label} range`);
  if (asOf) checkPeriod(result.asOf, asOf, `${label} as of`);
  const explained = explainActivityWeightAllocation(input);
  assert.deepEqual(explained.result, result.range, `${label} trace uses the report result`);
  assert.deepEqual(explained.monthly, result.monthly, `${label} trace uses the report months`);
}

assert.throws(
  () => calculatePerformanceWeightAllocation({ ...periodic, annualTarget: "0" }),
  /positive annual target/,
);

const missingAnnual = explainActivityWeightAllocation({ ...periodic, annualTarget: "" });
assert.equal(missingAnnual.result, null);
assert.match(missingAnnual.steps[0].expression, /positive annual target/);

const salvageTrace = explainActivityWeightAllocation({ ...salvage, startMonthIndex: 3 });
assert.deepEqual(
  salvageTrace.steps.find(({ label }) => label === "Opening running target"),
  { label: "Opening running target", expression: "September", result: "1500000" },
);
assert.deepEqual(
  salvageTrace.steps.find(({ label }) => label === "Allocated weight"),
  { label: "Allocated weight", expression: "20 × 1000000 ÷ 5000000", result: "4" },
);
assert.equal(salvageTrace.steps.find(({ label }) => label === "Points")?.result, "3.2");

const rateTrace = explainActivityWeightAllocation({
  ...periodic,
  annualWeight: "45",
  annualTarget: "75",
  unit: "PERCENT",
  plans: ["50", "75", "100"],
  actuals: ["40", "60", null],
  endMonthIndex: 2,
});
assert.equal(rateTrace.steps.find(({ label }) => label === "Annual allocation basis")?.result, "225");
assert.equal(rateTrace.steps.find(({ label }) => label === "Target used for allocation")?.result, "175");
assert.equal(rateTrace.steps.find(({ label }) => label === "Average target displayed")?.result, "87.5");
assert.equal(rateTrace.steps.find(({ label }) => label === "August points")?.result, "12");
assert.equal(rateTrace.steps.find(({ label }) => label === "Required actuals missing")?.expression, "September");
assert.equal(rateTrace.steps.find(({ label }) => label === "Points from recorded months")?.result, "12");

const decliningPlan = { ...salvage, plans: ["20", "40", null, "20"], annualTarget: "0" };
assert.equal(usesRunningLevelAllocation(decliningPlan), true);
assert.equal(usesRunningLevelAllocation(salvage), false);
const decliningTrace = explainActivityWeightAllocation(decliningPlan);
assert.match(
  decliningTrace.steps.find(({ label }) => label === "Running target levels")?.expression ?? "",
  /August \(40\).*October \(20\)/,
);
assert.equal(decliningTrace.steps.find(({ label }) => label === "Annual allocation basis")?.result, "80");
assert.equal(decliningTrace.steps.find(({ label }) => label === "Target used for achievement")?.result, "20");

console.log(`Verified ${scenarios.length} activity weight allocation scenarios.`);

const july: AllocationInput = {
  ...periodic,
  annualTarget: "100",
  plans: ["50"],
  actuals: ["40"],
  startMonthIndex: 0,
  endMonthIndex: 0,
};

function activity(overrides: Partial<AllocationInput>) {
  const input = { ...july, ...overrides };
  return {
    annualWeight: String(input.annualWeight),
    allocation: calculatePerformanceWeightAllocation(input),
  };
}

const operationsWeight = effectiveAnnualWeight(60);
const objectiveWeight = effectiveAnnualWeight(50, operationsWeight);
assert.equal(objectiveWeight, "30");
const outputWeight = effectiveAnnualWeight(40, objectiveWeight);
const qualityWeight = effectiveAnnualWeight(60, objectiveWeight);
assert.equal(outputWeight, "12");
assert.equal(qualityWeight, "18");
assert.equal(effectiveAnnualWeight(0.0001, "0.0000000001"), "0.0000000000000001");

const output = activity({ annualWeight: outputWeight });
const quality = activity({
  annualWeight: qualityWeight,
  unit: "PERCENT",
  annualTarget: "80",
  plans: ["80", "80", "80", "80"],
  actuals: ["80"],
});
const delivery = {
  annualWeight: objectiveWeight,
  allocation: rollUpPerformanceWeightAllocations([output, quality], 1),
};
const costControl = activity({
  annualWeight: objectiveWeight,
  unit: "ETB",
  direction: "LOWER_IS_BETTER",
  annualTarget: "400",
  plans: ["100"],
  actuals: ["125"],
});
const operations = {
  annualWeight: operationsWeight,
  allocation: rollUpPerformanceWeightAllocations([delivery, costControl], 1),
};
const growth = activity({
  annualWeight: effectiveAnnualWeight(40),
  mode: "CUMULATIVE_DELTA",
  annualTarget: "1000",
  plans: ["250"],
  actuals: ["212.5"],
});

const rollupScenarios = [
  {
    label: "Objective adds periodic count and periodic rate contributions",
    allocation: delivery.allocation,
    expected: { allocatedWeight: "10.5", score: "9.3", target: null, actual: null },
  },
  {
    label: "Perspective adds objective points without mixing units",
    allocation: operations.allocation,
    expected: { allocatedWeight: "18", score: "15.3", achievement: "85" },
  },
  {
    label: "Scorecard adds perspective contributions on the same basis",
    allocation: rollUpPerformanceWeightAllocations([operations, growth], 1),
    expected: { allocatedWeight: "28", score: "23.8", achievement: "85" },
  },
  {
    label: "Missing actual carries the approved allocation but leaves points unavailable",
    allocation: rollUpPerformanceWeightAllocations(
      [quality, activity({ annualWeight: outputWeight, actuals: [] })],
      1,
    ),
    expected: { allocatedWeight: "10.5", score: null, achievement: null },
  },
  {
    label: "One missing child allocation leaves the parent allocation unknown",
    allocation: rollUpPerformanceWeightAllocations(
      [quality, { annualWeight: outputWeight, allocation: null }],
      1,
    ),
    expected: { allocatedWeight: null, score: null, achievement: null },
  },
  {
    label: "A scheduled target of zero and a child with zero annual weight contribute zero",
    allocation: rollUpPerformanceWeightAllocations(
      [
        output,
        activity({ annualWeight: "8", plans: ["0"] }),
        { annualWeight: "0", allocation: null },
      ],
      1,
    ),
    expected: { allocatedWeight: "6", score: "4.8", achievement: "80", issue: null },
  },
  {
    label: "Over-allocated activity remains flagged in its parent",
    allocation: rollUpPerformanceWeightAllocations(
      [quality, activity({ annualWeight: outputWeight, plans: ["125"], actuals: ["100"] })],
      1,
    ),
    expected: { allocatedWeight: "19.5", score: "16.5", overAnnualTarget: true },
  },
] satisfies {
  label: string;
  allocation: ReturnType<typeof rollUpPerformanceWeightAllocations>;
  expected: ExpectedPeriod;
}[];

for (const { label, allocation, expected } of rollupScenarios) {
  checkPeriod(allocation.monthly[0], expected, `${label} month`);
  checkPeriod(allocation.range, expected, `${label} range`);
  checkPeriod(allocation.asOf, expected, `${label} as of`);
}

console.log(`Verified ${rollupScenarios.length} hierarchy weight allocation scenarios.`);

const partialPeriod: PerformanceWeightPeriod = {
  target: null,
  actual: null,
  allocatedWeight: null,
  achievement: null,
  score: null,
  issue: "A required target is missing.",
  knownAllocatedWeight: "2",
  knownScore: "0",
};
const partialActivity = {
  annualWeight: outputWeight,
  allocation: { monthly: [partialPeriod], range: partialPeriod, asOf: partialPeriod },
};
const partialObjective = {
  annualWeight: objectiveWeight,
  allocation: rollUpPerformanceWeightAllocations([partialActivity, quality], 1),
};
checkPeriod(partialObjective.allocation.range, {
  allocatedWeight: null,
  score: null,
  achievement: null,
  knownAllocatedWeight: "6.5",
  knownScore: "4.5",
}, "An incomplete activity contributes its known totals to the objective");

const partialPerspective = {
  annualWeight: operationsWeight,
  allocation: rollUpPerformanceWeightAllocations([partialObjective, costControl], 1),
};
const partialScorecard = rollUpPerformanceWeightAllocations([partialPerspective, growth], 1);
checkPeriod(partialScorecard.asOf, {
  allocatedWeight: null,
  score: null,
  achievement: null,
  knownAllocatedWeight: "24",
  knownScore: "19",
}, "The scorecard carries both known subtotals from its incomplete branch");

const recordedZero = rollUpPerformanceWeightAllocations([
  activity({ annualWeight: outputWeight, actuals: ["0"] }),
  activity({ annualWeight: qualityWeight, actuals: [] }),
  { ...partialActivity, annualWeight: "0" },
], 1);
checkPeriod(recordedZero.monthly[0], {
  allocatedWeight: "15",
  score: null,
  achievement: null,
  knownAllocatedWeight: undefined,
  knownScore: "0",
}, "A recorded zero remains a known subtotal and zero annual weight is skipped");

const noObservation = rollUpPerformanceWeightAllocations([
  { annualWeight: outputWeight, allocation: null },
], 1);
checkPeriod(noObservation.asOf, {
  allocatedWeight: null,
  score: null,
  knownAllocatedWeight: undefined,
  knownScore: undefined,
}, "Missing observations do not create a zero subtotal");
