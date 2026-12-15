import Decimal from "decimal.js";

import type {
  PerformanceWeightAllocation,
  PerformanceWeightPeriod,
} from "@/lib/performance-weight-allocation";

const Amount = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
const ZERO = new Amount(0);
const HUNDRED = new Amount(100);

type WeightedChild = {
  annualWeight: string;
  allocation: PerformanceWeightAllocation | null;
};

export function effectiveAnnualWeight(
  assignedWeight: number,
  parentAnnualWeight = "100",
): string {
  return new Amount(parentAnnualWeight).mul(assignedWeight).div(HUNDRED).toFixed();
}

function rollUpPeriod(
  children: readonly WeightedChild[],
  select: (allocation: PerformanceWeightAllocation) => PerformanceWeightPeriod,
): PerformanceWeightPeriod {
  let knownAllocatedWeight: Decimal | null = null;
  let knownScore: Decimal | null = null;
  let missingAllocation = false;
  let missingScore = false;
  let overAnnualTarget = false;

  for (const { allocation } of children) {
    const period = allocation ? select(allocation) : null;
    if (period?.overAnnualTarget) overAnnualTarget = true;

    const weight = period?.allocatedWeight ?? null;
    const knownWeight = weight ?? period?.knownAllocatedWeight;
    if (knownWeight !== undefined) {
      knownAllocatedWeight = (knownAllocatedWeight ?? ZERO).add(knownWeight);
    }

    if (weight === null) missingAllocation = true;
    else if (new Amount(weight).isZero()) continue;

    const score = period?.score ?? null;
    const knownPoints = score ?? period?.knownScore;
    if (score === null) missingScore = true;
    if (knownPoints !== undefined) {
      knownScore = (knownScore ?? ZERO).add(knownPoints);
    }
  }

  const allocatedWeight = knownAllocatedWeight ?? ZERO;
  const issues: string[] = [];
  if (missingAllocation) {
    issues.push("A contributing row’s allocation is unavailable.");
  } else if (allocatedWeight.isZero()) {
    issues.push("No weight is allocated for this period.");
  } else if (missingScore) {
    issues.push("A contributing row’s score is unavailable.");
  }
  if (overAnnualTarget) {
    issues.push("A target in this group exceeds its annual target.");
  }

  const score = !missingAllocation && !missingScore && allocatedWeight.gt(0)
    ? knownScore
    : null;

  return {
    target: null,
    actual: null,
    allocatedWeight: missingAllocation ? null : allocatedWeight.toFixed(),
    achievement: score?.mul(HUNDRED).div(allocatedWeight).toFixed() ?? null,
    score: score?.toFixed() ?? null,
    issue: issues.join(" ") || null,
    ...(missingAllocation && knownAllocatedWeight !== null
      ? { knownAllocatedWeight: knownAllocatedWeight.toFixed() }
      : {}),
    ...(score === null && knownScore !== null ? { knownScore: knownScore.toFixed() } : {}),
    ...(overAnnualTarget ? { overAnnualTarget: true } : {}),
  };
}

/** All contributions are expressed as shares of the same scorecard. */
export function rollUpPerformanceWeightAllocations(
  children: readonly WeightedChild[],
  monthCount: number,
): PerformanceWeightAllocation {
  const contributingChildren = children.filter(({ annualWeight }) =>
    new Amount(annualWeight).gt(0),
  );

  return {
    monthly: Array.from({ length: monthCount }, (_, index) =>
      rollUpPeriod(contributingChildren, (allocation) => allocation.monthly[index]),
    ),
    range: rollUpPeriod(contributingChildren, (allocation) => allocation.range),
    asOf: rollUpPeriod(contributingChildren, (allocation) => allocation.asOf),
  };
}
