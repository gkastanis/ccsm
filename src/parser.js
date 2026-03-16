import { EventType, ProgressSubtype } from "./constants.js";

/** Known top-level type values. */
const KNOWN_TYPES = new Set([
  EventType.PROGRESS,
  EventType.USER,
  EventType.ASSISTANT,
  EventType.SYSTEM,
  EventType.FILE_HISTORY,
  EventType.QUEUE_OP,
  EventType.LAST_PROMPT,
]);

/**
 * Parse a single JSONL line into a typed event object.
 * Returns null for blank lines or unparseable JSON.
 * Unknown event types pass through as EventType.UNKNOWN with _raw preserved.
 */
export function parseEvent(line) {
  const trimmed = line.trim();
  if (!trimmed) return null;

  let raw;
  try {
    raw = JSON.parse(trimmed);
  } catch {
    return null;
  }

  if (typeof raw !== "object" || raw === null) return null;

  const rawType = raw.type;
  const isKnown = KNOWN_TYPES.has(rawType);
  const type = isKnown ? rawType : EventType.UNKNOWN;

  // Common fields (vary per type — extract what exists).
  const event = {
    type,
    rawType: isKnown ? rawType : (rawType ?? "undefined"),
    uuid: raw.uuid ?? raw.messageId ?? null,
    parentUuid: raw.parentUuid ?? null,
    sessionId: raw.sessionId ?? null,
    timestamp: raw.timestamp ?? raw.snapshot?.timestamp ?? null,
    slug: raw.slug ?? null,
    _raw: raw,
  };

  // Type-specific enrichment.
  if (type === EventType.PROGRESS && raw.data) {
    event.progressType = raw.data.type ?? null;
  }

  if (type === EventType.ASSISTANT && raw.message) {
    event.model = raw.message.model ?? null;
    event.content = raw.message.content ?? [];
    event.usage = raw.message.usage ?? null;
  }

  if (type === EventType.USER && raw.message) {
    event.content = raw.message.content ?? null;
  }

  if (type === EventType.SYSTEM) {
    event.subtype = raw.subtype ?? null;
    event.hookInfos = raw.hookInfos ?? [];
  }

  if (type === EventType.QUEUE_OP) {
    event.operation = raw.operation ?? null;
    event.queueContent = raw.content ?? null;
  }

  return event;
}

/**
 * Check first N events for expected field patterns.
 * Returns { compatible: boolean, warnings: string[] }.
 */
export function detectVersion(events, expected = 5) {
  const warnings = [];
  const sample = events.slice(0, expected);

  if (sample.length === 0) {
    return { compatible: true, warnings: [] };
  }

  const hasTimestamp = sample.some((e) => e.timestamp);
  const hasType = sample.every((e) => e._raw.type);

  if (!hasTimestamp) {
    warnings.push(
      "No timestamp fields found in sample — possible schema change.",
    );
  }
  if (!hasType) {
    warnings.push('Some events lack a "type" field — possible schema change.');
  }

  return { compatible: warnings.length === 0, warnings };
}
