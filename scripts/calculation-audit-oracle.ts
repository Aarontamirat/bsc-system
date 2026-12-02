// Independent expected results: integer fractions, with no production helpers.
// Keep this separate so database, browser and pure-function audits share the oracle.
export type Fraction = { n: bigint; d: bigint };
function gcd(a: bigint, b: bigint): bigint {
  while (b) [a, b] = [b, a % b];
  return a < BigInt("0") ? -a : a;
}
export function fraction(n: bigint, d = BigInt("1")): Fraction {
  if (!d) throw new Error("Oracle division by zero");
  if (d < BigInt("0")) { n = -n; d = -d; }
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
}
export function decimal(value: string | number): Fraction {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(String(value));
  if (!match) throw new Error(`Oracle requires a nonnegative decimal: ${value}`);
  const places = match[2] ?? "";
  return fraction(BigInt(match[1] + places), BigInt("10") ** BigInt(places.length));
}
export const add = (a: Fraction, b: Fraction) => fraction(a.n * b.d + b.n * a.d, a.d * b.d);
export const mul = (a: Fraction, b: Fraction) => fraction(a.n * b.n, a.d * b.d);
export const div = (a: Fraction, b: Fraction) => fraction(a.n * b.d, a.d * b.n);
export const compare = (a: Fraction, b: Fraction) => a.n * b.d - b.n * a.d;
export const ZERO = fraction(BigInt("0"));
export const HUNDRED = fraction(BigInt("100"));
export const sum = (values: Fraction[]) => values.reduce(add, ZERO);
export function decimalText(a: Fraction, places = 45): string {
  const sign = a.n < BigInt("0") ? "-" : "";
  const n = a.n < BigInt("0") ? -a.n : a.n;
  const integer = n / a.d;
  const tail = ((n % a.d) * BigInt("10") ** BigInt(places)) / a.d;
  return `${sign}${integer}.${tail.toString().padStart(places, "0")}`;
}
export function fixed4(value: bigint): string {
  return `${value / BigInt("10000")}.${(value % BigInt("10000")).toString().padStart(4, "0")}`;
}
export type Series = { plans: (string | null)[]; actuals: (string | null)[] };
export type Mode = "PERIODIC" | "CUMULATIVE_YTD" | "CUMULATIVE_DELTA";
export type Direction = "HIGHER_IS_BETTER" | "LOWER_IS_BETTER";
export type OracleActivity = {
  plan: Fraction; actual: Fraction; complete: boolean; required: number[];
  missing: number[]; achievement: Fraction | null; raw: Fraction | null;
  weighted: Fraction; status: "NO_PLAN" | "GREEN" | "YELLOW" | "RED";
};
export function performance(plan: Fraction, actual: Fraction, complete: boolean, direction: Direction, weight: Fraction): Pick<OracleActivity, "achievement" | "raw" | "weighted" | "status"> {
  if (!plan.n) return { achievement: null, raw: null, weighted: ZERO, status: "NO_PLAN" };
  if (!complete) return { achievement: ZERO, raw: null, weighted: ZERO, status: "RED" };
  const raw = direction === "LOWER_IS_BETTER" && !actual.n ? null : mul(div(direction === "LOWER_IS_BETTER" ? plan : actual, direction === "LOWER_IS_BETTER" ? actual : plan), HUNDRED);
  const achievement = raw === null || compare(raw, HUNDRED) > BigInt("0") ? HUNDRED : raw;
  return {
    achievement, raw, weighted: div(mul(achievement, weight), HUNDRED),
    status: compare(achievement, HUNDRED) >= BigInt("0") ? "GREEN" : compare(achievement, fraction(BigInt("80"))) >= BigInt("0") ? "YELLOW" : "RED",
  };
}
export function activity(series: Series, unit: string, mode: Mode, direction: Direction, months: readonly number[], weight = "100"): OracleActivity {
  const end = Math.max(...months);
  const indexes = mode === "CUMULATIVE_YTD" ? [end] : mode === "CUMULATIVE_DELTA" ? Array.from({ length: end + 1 }, (_, i) => i) : [...new Set(months)];
  const required = indexes.filter(i => series.plans[i] !== null && decimal(series.plans[i]!).n > BigInt("0"));
  const scoring = mode === "PERIODIC" && required.length ? required : indexes;
  const planValues = scoring.filter(i => series.plans[i] !== null).map(i => decimal(series.plans[i]!));
  const actualValues = scoring.filter(i => series.actuals[i] !== null).map(i => decimal(series.actuals[i]!));
  const average = mode === "PERIODIC" && unit === "PERCENT";
  const plan = average && planValues.length ? div(sum(planValues), fraction(BigInt(planValues.length))) : sum(planValues);
  const actual = average && actualValues.length ? div(sum(actualValues), fraction(BigInt(actualValues.length))) : sum(actualValues);
  const missing = required.filter(i => series.actuals[i] === null);
  const complete = missing.length === 0;
  return { plan, actual, required, missing, complete, ...performance(plan, actual, complete, direction, decimal(weight)) };
}
export function combine(children: { weight: Fraction; score: Fraction; hasPlan: boolean }[]): { score: Fraction; hasPlan: boolean } {
  const included = children.filter(x => x.hasPlan);
  const weights = sum(included.map(x => x.weight));
  return !weights.n ? { score: ZERO, hasPlan: false } : { score: div(sum(included.map(x => mul(x.score, x.weight))), weights), hasPlan: true };
}
export function seededRandom(seed: number) {
  let state = seed >>> 0;
  return (limit: number) => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state % limit; };
}
