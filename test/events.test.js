import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEvent } from "../src/parser.js";
import {
  extractText,
  extractToolUses,
  extractUsage,
  extractFilePaths,
  summarize,
} from "../src/events.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixturePath = join(__dirname, "fixtures", "sample-session.jsonl");
const lines = readFileSync(fixturePath, "utf-8").split("\n").filter(Boolean);
const events = lines.map(parseEvent);

describe("extractText", () => {
  it("extracts text from user message", () => {
    const text = extractText(events[2]);
    expect(text).toBe("Design an implementation plan for CCSM");
  });

  it("extracts text from assistant message", () => {
    const text = extractText(events[3]);
    expect(text).toBe("I'll design the CCSM implementation plan.");
  });

  it("returns null for tool_result-only user messages", () => {
    const text = extractText(events[4]);
    expect(text).toBeNull();
  });

  it("returns null for non user/assistant events", () => {
    expect(extractText(events[0])).toBeNull();
    expect(extractText(null)).toBeNull();
  });
});

describe("extractToolUses", () => {
  it("extracts tool_use from assistant", () => {
    const tools = extractToolUses(events[3]);
    expect(tools).toHaveLength(1);
    expect(tools[0].name).toBe("Read");
    expect(tools[0].inputSummary).toBe("/home/user/project/CLAUDE.md");
  });

  it("returns empty for non-assistant events", () => {
    expect(extractToolUses(events[2])).toEqual([]);
    expect(extractToolUses(null)).toEqual([]);
  });
});

describe("extractUsage", () => {
  it("extracts token counts from assistant", () => {
    const usage = extractUsage(events[3]);
    expect(usage.inputTokens).toBe(1500);
    expect(usage.outputTokens).toBe(200);
    expect(usage.cacheRead).toBe(5000);
  });

  it("returns null for non-assistant events", () => {
    expect(extractUsage(events[2])).toBeNull();
  });
});

describe("extractFilePaths", () => {
  it("extracts file_path from Read tool_use", () => {
    const paths = extractFilePaths(events[3]);
    expect(paths).toContain("/home/user/project/CLAUDE.md");
  });

  it("returns empty for non-assistant events", () => {
    expect(extractFilePaths(events[0])).toEqual([]);
  });
});

describe("summarize", () => {
  it("summarizes user text message", () => {
    const s = summarize(events[2]);
    expect(s).toContain("Design an implementation plan");
  });

  it("summarizes assistant with tool_use", () => {
    const s = summarize(events[3]);
    expect(s).toContain("Read");
  });

  it("summarizes tool_result user message", () => {
    const s = summarize(events[4]);
    // Should extract content or fall back to tool_result ID.
    expect(s).toMatch(/result|tool_result/);
  });

  it("summarizes bash_progress", () => {
    const s = summarize(events[5]);
    expect(s).toContain("bash");
    expect(s).toContain("3s");
  });

  it("summarizes system event", () => {
    const s = summarize(events[6]);
    expect(s).toContain("stop hooks");
    expect(s).toContain("2 hooks");
  });

  it("summarizes agent_progress with prompt", () => {
    const s = summarize(events[7]);
    expect(s).toContain("agent");
    expect(s).toContain("Explore the JSONL");
  });

  it("summarizes agent_progress with nested tool calls", () => {
    const s = summarize(events[10]);
    expect(s).toContain("agent");
    expect(s).toContain("Read");
    expect(s).toContain("app.js");
    expect(s).toContain("Bash");
  });

  it("summarizes agent_progress heartbeat as agent ID", () => {
    const s = summarize(events[11]);
    expect(s).toBe("agent: ad2ea1e95b3d29350");
  });

  it("summarizes queue-operation", () => {
    const s = summarize(events[8]);
    expect(s).toContain("enqueue");
    expect(s).toContain("BUSINESS_INDEX");
  });

  it("summarizes unknown type", () => {
    const s = summarize(events[9]);
    expect(s).toContain("invented-future-type");
  });

  it("returns null for null input", () => {
    expect(summarize(null)).toBeNull();
  });
});
