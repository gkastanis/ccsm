import { useState } from "react";
import { ICON_MAP } from "../lib/constants.js";
import { formatRelative } from "../lib/timeFormat.js";
import DetailPane from "./DetailPane.jsx";

/**
 * Single feed entry — timestamp + icon + summary/narration.
 * Click to expand detail view (except narration entries).
 */
export default function FeedEntry({ entry }) {
  const isNarration = entry.eventType === "narration";
  const canExpand = !isNarration && hasDetail(entry);
  const [expanded, setExpanded] = useState(false);

  const summary = entry.summary || entry.eventType || "event";
  const isThinking = summary.startsWith("thinking:");
  const isResult = summary.startsWith("result:");
  const icon = isNarration
    ? "\uD83D\uDCAC"
    : isThinking
      ? "\uD83D\uDCA1"
      : isResult
        ? "\uD83D\uDCE4"
        : (ICON_MAP[entry.toolName] ?? iconForType(entry.eventType));
  const text = isNarration ? entry.narration : summary;
  const time = formatRelative(entry.timestamp);

  const impactLevel = entry.impactLevel;
  const impactBadge =
    impactLevel === "high" ? (
      <span className="ml-1 px-1 py-0.5 text-[10px] rounded bg-orange-500/20 text-orange-300">
        HIGH
      </span>
    ) : impactLevel === "medium" ? (
      <span className="ml-1 px-1 py-0.5 text-[10px] rounded bg-blue-500/20 text-blue-300">
        MED
      </span>
    ) : null;

  const featureBadge = entry.featureId ? (
    <span className="ml-1 px-1 py-0.5 text-[10px] rounded bg-indigo-500/20 text-indigo-300">
      {entry.featureId}
    </span>
  ) : null;

  const driftBorder = entry.isDrift ? "border-l-2 border-red-500/60" : "";

  const handleClick = () => {
    if (canExpand) setExpanded((prev) => !prev);
  };

  return (
    <div>
      <div
        onClick={handleClick}
        className={`flex items-start gap-2 py-1.5 px-2 text-sm font-sans ${
          canExpand ? "cursor-pointer hover:bg-gray-700/30" : ""
        } ${
          isNarration
            ? "bg-purple-500/5 border-l-2 border-purple-500/30"
            : isThinking
              ? "bg-yellow-500/5 border-l-2 border-yellow-500/20 text-gray-400 italic"
              : isResult
                ? "bg-emerald-500/5 border-l-2 border-emerald-500/20"
                : driftBorder
        }`}
      >
        <span className="flex-shrink-0 w-5 text-center">{icon}</span>
        {canExpand && (
          <span className="flex-shrink-0 text-[10px] text-gray-500 mt-0.5 select-none">
            {expanded ? "\u25BC" : "\u25B6"}
          </span>
        )}
        <span className="flex-1 text-gray-300 break-words">
          {text}
          {featureBadge}
          {impactBadge}
        </span>
        <span className="flex-shrink-0 text-xs text-gray-500 tabular-nums whitespace-nowrap font-mono">
          {time}
        </span>
      </div>
      {expanded && <DetailPane entry={entry} />}
    </div>
  );
}

/**
 * Check if an entry has detail data worth expanding.
 */
function hasDetail(entry) {
  if (entry.content) return true;
  if (entry.usage) return true;
  if (entry.progressData) return true;
  return false;
}

function iconForType(eventType) {
  switch (eventType) {
    case "user":
      return "\uD83D\uDC64";
    case "assistant":
      return "\uD83E\uDD16";
    case "progress":
      return "\u2699\uFE0F";
    case "system":
      return "\uD83D\uDCE1";
    default:
      return "\u25CF";
  }
}
