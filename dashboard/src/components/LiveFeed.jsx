import { useRef, useEffect, useState, useCallback } from "react";
import FeedEntry from "./FeedEntry.jsx";
import { ICON_MAP } from "../lib/constants.js";

const BOTTOM_THRESHOLD = 40;

function iconForEntry(entry) {
  if (entry.eventType === "narration") return "\uD83D\uDCAC";
  const summary = entry.summary ?? "";
  if (summary.startsWith("thinking:")) return "\uD83D\uDCA1";
  if (summary.startsWith("result:")) return "\uD83D\uDCE4";
  return ICON_MAP[entry.toolName] ?? "\u25CF";
}

/**
 * Scrolling live feed panel with sticky auto-scroll.
 * Scrolling up detaches auto-scroll and shows a bottom overlay with the latest entry.
 * Scrolling back to bottom (or clicking the overlay) re-attaches.
 */
export default function LiveFeed({ feed }) {
  const endRef = useRef(null);
  const containerRef = useRef(null);
  const [isSticky, setIsSticky] = useState(true);

  const handleScroll = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < BOTTOM_THRESHOLD;
    setIsSticky(atBottom);
  }, []);

  useEffect(() => {
    if (isSticky) {
      endRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [feed.length, isSticky]);

  const scrollToBottom = useCallback(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
    setIsSticky(true);
  }, []);

  const latestEntry = feed.length > 0 ? feed[feed.length - 1] : null;

  return (
    <div className="flex flex-col h-full">
      <div className="px-3 py-2 border-b border-gray-800">
        <h2 className="text-sm font-semibold text-gray-400 uppercase tracking-wide">Live Feed</h2>
      </div>
      <div
        ref={containerRef}
        onScroll={handleScroll}
        className="relative flex-1 overflow-y-auto divide-y divide-gray-800/50"
      >
        {feed.length === 0 ? (
          <div className="p-4 text-gray-500 text-sm">Waiting for events...</div>
        ) : (
          feed.map((entry, i) => <FeedEntry key={entry.uuid ?? i} entry={entry} />)
        )}
        <div ref={endRef} />
      </div>

      {/* Bottom overlay — shows latest entry when scrolled away from bottom */}
      {!isSticky && latestEntry && (
        <button
          type="button"
          onClick={scrollToBottom}
          className="flex items-center gap-2 w-full px-3 py-1.5 border-t border-gray-700 bg-gray-900/90 backdrop-blur-sm text-left cursor-pointer hover:bg-gray-800/90 transition-colors"
        >
          <span className="text-xs flex-shrink-0">{iconForEntry(latestEntry)}</span>
          <span className="text-xs text-gray-300 truncate flex-1">
            {latestEntry.narration ?? latestEntry.summary ?? latestEntry.eventType}
          </span>
          <span className="text-gray-500 text-xs flex-shrink-0">{"\u2193"}</span>
        </button>
      )}
    </div>
  );
}
