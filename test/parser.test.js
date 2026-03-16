import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEvent, detectVersion } from "../src/parser.js";
import { EventType } from "../src/constants.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixturePath = join(__dirname, "fixtures", "sample-session.jsonl");
const lines = readFileSync(fixturePath, "utf-8").split("\n").filter(Boolean);

describe("parseEvent", () => {
  it("parses file-history-snapshot", () => {
    const event = parseEvent(lines[0]);
    expect(event.type).toBe(EventType.FILE_HISTORY);
    expect(event.uuid).toBe("5e416ee6-b8c7-4410-a34b-14e2d289bcc2");
  });

  it("parses hook_progress", () => {
    const event = parseEvent(lines[1]);
    expect(event.type).toBe(EventType.PROGRESS);
    expect(event.progressType).toBe("hook_progress");
    expect(event.sessionId).toBe("test-session-001");
  });

  it("parses user message with text", () => {
    const event = parseEvent(lines[2]);
    expect(event.type).toBe(EventType.USER);
    expect(event.content).toBe("Design an implementation plan for CCSM");
  });

  it("parses assistant message with tool_use", () => {
    const event = parseEvent(lines[3]);
    expect(event.type).toBe(EventType.ASSISTANT);
    expect(event.content).toHaveLength(2);
    expect(event.content[0].type).toBe("text");
    expect(event.content[1].type).toBe("tool_use");
    expect(event.model).toBe("claude-opus-4-6");
    expect(event.usage.input_tokens).toBe(1500);
  });

  it("parses user tool_result", () => {
    const event = parseEvent(lines[4]);
    expect(event.type).toBe(EventType.USER);
    expect(Array.isArray(event.content)).toBe(true);
    expect(event.content[0].type).toBe("tool_result");
  });

  it("parses bash_progress", () => {
    const event = parseEvent(lines[5]);
    expect(event.type).toBe(EventType.PROGRESS);
    expect(event.progressType).toBe("bash_progress");
  });

  it("parses system event", () => {
    const event = parseEvent(lines[6]);
    expect(event.type).toBe(EventType.SYSTEM);
    expect(event.subtype).toBe("stop_hook_summary");
    expect(event.hookInfos).toHaveLength(2);
  });

  it("parses agent_progress", () => {
    const event = parseEvent(lines[7]);
    expect(event.type).toBe(EventType.PROGRESS);
    expect(event.progressType).toBe("agent_progress");
  });

  it("parses queue-operation", () => {
    const event = parseEvent(lines[8]);
    expect(event.type).toBe(EventType.QUEUE_OP);
    expect(event.operation).toBe("enqueue");
    expect(event.queueContent).toBe("@docs/semantic/00_BUSINESS_INDEX.md");
  });

  it("returns UNKNOWN for unrecognized types", () => {
    const event = parseEvent(lines[9]);
    expect(event.type).toBe(EventType.UNKNOWN);
    expect(event.rawType).toBe("invented-future-type");
    expect(event._raw.foo).toBe("bar");
  });

  it("returns null for malformed JSON", () => {
    const event = parseEvent(lines[12]);
    expect(event).toBeNull();
  });

  it("returns null for empty lines", () => {
    expect(parseEvent("")).toBeNull();
    expect(parseEvent("   ")).toBeNull();
  });
});

describe("detectVersion", () => {
  it("reports compatible for valid events", () => {
    const events = lines.slice(0, 5).map(parseEvent).filter(Boolean);
    const { compatible, warnings } = detectVersion(events);
    expect(compatible).toBe(true);
    expect(warnings).toHaveLength(0);
  });

  it("handles empty arrays", () => {
    const { compatible } = detectVersion([]);
    expect(compatible).toBe(true);
  });
});
