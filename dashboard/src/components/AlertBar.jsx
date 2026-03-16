import { ALERT_COLORS } from "../lib/constants.js";
import { formatRelative } from "../lib/timeFormat.js";

const ALERT_ICONS = {
  drift: "\u26A0\uFE0F",
  loop: "\uD83D\uDD04",
  undocumented: "\uD83D\uDCCB",
  error: "\u274C",
};

/**
 * Bottom alert bar — colored alert pills with icons and elapsed time.
 */
export default function AlertBar({ alerts }) {
  if (!alerts?.length) return null;

  return (
    <div className="flex items-center gap-2 px-4 py-2 bg-gray-900/95 border-t border-gray-800 backdrop-blur-sm animate-alert-pulse">
      {alerts.map((alert) => (
        <span
          key={alert.type}
          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium border ${ALERT_COLORS[alert.level] ?? ALERT_COLORS.amber}`}
        >
          <span>{ALERT_ICONS[alert.type] ?? "\u26A0\uFE0F"}</span>
          <span className="font-bold">{alert.type.toUpperCase()}</span>
          <span>{alert.message}</span>
          {alert.timestamp && (
            <span className="text-[10px] opacity-70 font-mono">
              {formatRelative(alert.timestamp)}
            </span>
          )}
        </span>
      ))}
    </div>
  );
}
