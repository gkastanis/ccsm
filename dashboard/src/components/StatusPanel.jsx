/**
 * Status panel — health score, current module, flags, semantic match rate.
 */
export default function StatusPanel({
  healthScore,
  currentModule,
  alerts,
  semanticMatchRate,
  latestNarration,
  feed,
}) {
  const scoreColor =
    healthScore >= 70
      ? "text-green-400"
      : healthScore >= 40
        ? "text-amber-400"
        : "text-red-400";

  const barColor =
    healthScore >= 70
      ? "bg-green-500"
      : healthScore >= 40
        ? "bg-amber-500"
        : "bg-red-500";

  const flags = deriveFlags(alerts);

  return (
    <div className="flex flex-col gap-4 p-4 h-full overflow-y-auto">
      {/* Health score */}
      <section>
        <h3 className="text-[10px] uppercase tracking-widest text-gray-500 mb-2">
          Health
        </h3>
        <div className="flex items-baseline gap-2">
          <span className={`text-4xl font-bold tabular-nums ${scoreColor}`}>
            {healthScore}
          </span>
          <span className="text-sm text-gray-500">/ 100</span>
        </div>
        <div className="mt-2 h-1.5 rounded-full bg-gray-800 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-500 ${barColor}`}
            style={{ width: `${Math.min(100, Math.max(0, healthScore))}%` }}
          />
        </div>
      </section>

      {/* Current module */}
      <section>
        <h3 className="text-[10px] uppercase tracking-widest text-gray-500 mb-1">
          Module
        </h3>
        <span className="text-sm text-gray-200">{currentModule ?? "—"}</span>
      </section>

      {/* Flags */}
      <section>
        <h3 className="text-[10px] uppercase tracking-widest text-gray-500 mb-2">
          Flags
        </h3>
        <div className="flex flex-col gap-1.5">
          {flags.map((flag) => (
            <div key={flag.label} className="flex items-center gap-2 text-sm">
              <span
                className={`w-2 h-2 rounded-full flex-shrink-0 ${
                  flag.active
                    ? "bg-red-400 status-dot-glow text-red-400"
                    : "bg-green-500/60"
                }`}
              />
              <span className={flag.active ? "text-red-300" : "text-gray-400"}>
                {flag.label}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Semantic match rate */}
      {semanticMatchRate != null && (
        <section>
          <h3 className="text-[10px] uppercase tracking-widest text-gray-500 mb-1">
            Semantic Match
          </h3>
          <span className="text-lg font-semibold text-indigo-300 tabular-nums">
            {Math.round(semanticMatchRate * 100)}%
          </span>
        </section>
      )}

      {/* Narration — at the bottom, fills remaining space */}
      <section className="flex-1 mt-auto overflow-y-auto">
        <h3 className="text-[10px] uppercase tracking-widest text-gray-500 mb-1">
          Narration
        </h3>
        {latestNarration ? (
          <p className="text-sm text-purple-300/90 italic leading-relaxed">
            {latestNarration}
          </p>
        ) : (
          <>
            <p className="text-[9px] uppercase tracking-wide text-gray-600 mb-0.5">
              From events
            </p>
            <p className="text-sm text-gray-400 leading-relaxed">
              {latestFeedSummaries(feed)}
            </p>
          </>
        )}
      </section>
    </div>
  );
}

function latestFeedSummaries(feed, count = 3) {
  if (!feed || feed.length === 0) return "Waiting for events...";
  const summaries = [];
  for (let i = feed.length - 1; i >= 0 && summaries.length < count; i--) {
    const text = feed[i].summary || feed[i].narration;
    if (text) summaries.push(text);
  }
  if (summaries.length === 0) return "Waiting for events...";
  return summaries.reverse().join(" → ");
}

function deriveFlags(alerts) {
  const types = new Set((alerts ?? []).map((a) => a.type));
  return [
    { label: "Drift", active: types.has("drift") },
    { label: "Loop", active: types.has("loop") },
    { label: "Undocumented", active: types.has("undocumented") },
  ];
}
