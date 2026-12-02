import type { DashboardTrend } from "@/lib/dashboard-types";

/**
 * Monthly score trend.
 *
 * One series, so no legend: the card title names it. Months that produced no
 * comparable score are gaps in the line, never zero drops — a missing month is
 * missing information, not poor performance. Each point carries a native
 * tooltip and a table twin holds every value, so nothing is reachable only by
 * hovering.
 */
export function ScoreTrendChart({
  trend,
  selectedMonthIndex,
}: {
  trend: DashboardTrend;
  selectedMonthIndex: number | null;
}) {
  const points = trend.points;
  const scored = points.filter(
    (point): point is (typeof points)[number] & { score: number } =>
      point.score !== null,
  );

  if (scored.length === 0) {
    return (
      <div className="rounded-lg border border-dashed p-6 text-sm text-slate-500">
        No department in this view produced a comparable score in any month of
        this fiscal year, so there is no trend to draw yet.
      </div>
    );
  }

  const width = 660;
  const height = 230;
  const padding = { top: 16, right: 18, bottom: 30, left: 38 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;

  const xFor = (index: number) =>
    padding.left + (plotWidth * index) / Math.max(points.length - 1, 1);
  const yFor = (score: number) =>
    padding.top + plotHeight - (plotHeight * Math.min(Math.max(score, 0), 100)) / 100;

  // Split into runs of consecutive scored months so a gap stays a gap instead
  // of being bridged by an imaginary line.
  const segments: { x: number; y: number }[][] = [];
  let current: { x: number; y: number }[] = [];

  points.forEach((point, index) => {
    if (point.score === null) {
      if (current.length > 0) {
        segments.push(current);
        current = [];
      }
      return;
    }

    current.push({ x: xFor(index), y: yFor(point.score) });
  });

  if (current.length > 0) {
    segments.push(current);
  }

  const gridValues = [0, 25, 50, 75, 100];
  const selectedPoint =
    selectedMonthIndex === null
      ? null
      : points.find((point) => point.monthIndex === selectedMonthIndex) ?? null;

  // Direct-label selectively: the selected month when there is one, otherwise
  // the latest month with a score. Everything else stays on the axis/table.
  const labelledPoint =
    selectedPoint && selectedPoint.score !== null
      ? selectedPoint
      : scored[scored.length - 1];

  const labelledIndex = points.findIndex(
    (point) => point.monthIndex === labelledPoint.monthIndex,
  );

  return (
    <div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Monthly score trend for ${trend.scopeLabel}. ${scored.length} of ${points.length} months have a comparable score.`}
        className="h-auto w-full">
        {gridValues.map((value) => (
          <g key={value}>
            <line
              x1={padding.left}
              x2={width - padding.right}
              y1={yFor(value)}
              y2={yFor(value)}
              className="stroke-slate-200 dark:stroke-slate-800"
              strokeWidth={1}
            />
            <text
              x={padding.left - 8}
              y={yFor(value) + 3.5}
              textAnchor="end"
              className="fill-slate-500 text-[10px] tabular-nums dark:fill-slate-400">
              {value}
            </text>
          </g>
        ))}

        {selectedPoint ? (
          <line
            x1={xFor(
              points.findIndex(
                (point) => point.monthIndex === selectedPoint.monthIndex,
              ),
            )}
            x2={xFor(
              points.findIndex(
                (point) => point.monthIndex === selectedPoint.monthIndex,
              ),
            )}
            y1={padding.top}
            y2={padding.top + plotHeight}
            className="stroke-sky-400 dark:stroke-sky-500"
            strokeWidth={1}
            strokeDasharray="0"
          />
        ) : null}

        {segments.map((segment, index) =>
          segment.length === 1 ? (
            <circle
              key={index}
              cx={segment[0].x}
              cy={segment[0].y}
              r={5}
              className="fill-sky-600 dark:fill-sky-400"
            />
          ) : (
            <polyline
              key={index}
              points={segment.map((point) => `${point.x},${point.y}`).join(" ")}
              fill="none"
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              className="stroke-sky-600 dark:stroke-sky-400"
            />
          ),
        )}

        {points.map((point) =>
          point.score === null ? null : (
            <circle
              key={point.monthIndex}
              cx={xFor(points.indexOf(point))}
              cy={yFor(point.score)}
              r={point.monthIndex === labelledPoint.monthIndex ? 5 : 3.5}
              className="fill-sky-600 stroke-white dark:fill-sky-400 dark:stroke-slate-900"
              strokeWidth={2}>
              <title>
                {`${point.longName}: ${point.score.toFixed(1)} — ${point.scoredDepartmentCount} department${
                  point.scoredDepartmentCount === 1 ? "" : "s"
                } scored`}
              </title>
            </circle>
          ),
        )}

        {points.map((point, index) => (
          <text
            key={`label-${point.monthIndex}`}
            x={xFor(index)}
            y={height - 8}
            textAnchor="middle"
            className="fill-slate-500 text-[10px] dark:fill-slate-400">
            {point.shortName}
          </text>
        ))}

        {labelledPoint.score !== null ? (
          <text
            x={xFor(labelledIndex)}
            y={yFor(labelledPoint.score) - 10}
            textAnchor={
              labelledIndex === points.length - 1
                ? "end"
                : labelledIndex === 0
                  ? "start"
                  : "middle"
            }
            className="fill-slate-700 text-[11px] font-semibold tabular-nums dark:fill-slate-200">
            {labelledPoint.score.toFixed(1)}
          </text>
        ) : null}
      </svg>

      <p className="mt-1 text-xs text-slate-500">
        {trend.scope === "department"
          ? `${trend.scopeLabel}, each month scored on its own plans and actuals.`
          : trend.scopeLabel}
        {selectedMonthIndex === null
          ? ""
          : " The highlighted month is the one chosen in the filters above; the trend itself always spans the fiscal year."}
      </p>

      <details className="mt-3 text-xs">
        <summary className="cursor-pointer text-slate-500 hover:text-slate-700 dark:hover:text-slate-300">
          View as table
        </summary>
        <table className="mt-2 w-full text-left">
          <thead>
            <tr className="border-b text-slate-500">
              <th scope="col" className="py-1 pr-2 font-medium">
                Month
              </th>
              <th scope="col" className="py-1 pr-2 text-right font-medium">
                Score
              </th>
              <th scope="col" className="py-1 text-right font-medium">
                Departments scored
              </th>
            </tr>
          </thead>
          <tbody>
            {points.map((point) => (
              <tr key={point.monthIndex} className="border-b last:border-0">
                <td className="py-1 pr-2">{point.longName}</td>
                <td className="py-1 pr-2 text-right tabular-nums">
                  {point.score === null ? "No score" : point.score.toFixed(1)}
                </td>
                <td className="py-1 text-right tabular-nums">
                  {point.scoredDepartmentCount}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
