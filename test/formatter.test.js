import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEvent } from "../src/parser.js";
import {
  format,
  formatPlan,
  formatNarration,
  formatAnalysis,
} from "../src/formatter.js";
import { FilterMode, PlanStatus } from "../src/constants.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixturePath = join(__dirname, "fixtures", "sample-session.jsonl");
const lines = readFileSync(fixturePath, "utf-8").split("\n").filter(Boolean);
const events = lines.map(parseEvent);

// Strip ANSI codes for content assertions.
function stripAnsi(str) {
  return str.replace(/\x1b\[[0-9;]*m/g, "");
}

describe("format", () => {
  it("formats user message with timestamp", () => {
    const output = format(events[2]);
    expect(output).not.toBeNull();
    const plain = stripAnsi(output);
    expect(plain).toMatch(/\d{2}:\d{2}:\d{2}/);
    expect(plain).toContain("[user]");
    expect(plain).toContain("Design an implementation plan");
  });

  it("formats assistant with tool_use", () => {
    const output = format(events[3]);
    expect(output).not.toBeNull();
    const plain = stripAnsi(output);
    expect(plain).toContain("[assistant]");
    expect(plain).toContain("Read");
  });

  it("formats bash_progress", () => {
    const output = format(events[5]);
    expect(output).not.toBeNull();
    const plain = stripAnsi(output);
    expect(plain).toContain("[bash]");
  });

  it("formats unknown type with label", () => {
    const output = format(events[9]);
    expect(output).not.toBeNull();
    const plain = stripAnsi(output);
    expect(plain).toContain("[unknown]");
    expect(plain).toContain("invented-future-type");
  });

  it("returns null for null event", () => {
    expect(format(null)).toBeNull();
  });
});

describe("filter modes", () => {
  it("default mode filters out hooks", () => {
    const hookEvent = events[1]; // hook_progress
    expect(format(hookEvent, FilterMode.DEFAULT)).toBeNull();
  });

  it("default mode filters out file-history", () => {
    const fhEvent = events[0]; // file-history-snapshot
    expect(format(fhEvent, FilterMode.DEFAULT)).toBeNull();
  });

  it("verbose mode shows hooks", () => {
    const hookEvent = events[1];
    expect(format(hookEvent, FilterMode.VERBOSE)).not.toBeNull();
  });

  it("quiet mode shows only text user/assistant", () => {
    // User text — should show.
    expect(format(events[2], FilterMode.QUIET)).not.toBeNull();

    // Tool result user — no text block.
    expect(format(events[4], FilterMode.QUIET)).toBeNull();

    // bash_progress — should not show.
    expect(format(events[5], FilterMode.QUIET)).toBeNull();

    // Queue — should not show.
    expect(format(events[8], FilterMode.QUIET)).toBeNull();
  });
});

describe("formatPlan", () => {
  it("returns null for null/empty plan", () => {
    expect(formatPlan(null)).toBeNull();
    expect(formatPlan({ steps: [] })).toBeNull();
  });

  it("renders steps with status icons", () => {
    const plan = {
      steps: [
        { id: 1, text: "Create module", status: PlanStatus.COMPLETED },
        { id: 2, text: "Add tests", status: PlanStatus.CURRENT },
        { id: 3, text: "Wire up CLI", status: PlanStatus.PENDING },
      ],
    };
    const output = formatPlan(plan);
    const plain = stripAnsi(output);

    expect(plain).toContain("Plan:");
    expect(plain).toContain("1. Create module");
    expect(plain).toContain("2. Add tests");
    expect(plain).toContain("3. Wire up CLI");
  });

  it("handles skipped status", () => {
    const plan = {
      steps: [{ id: 1, text: "Skipped step", status: PlanStatus.SKIPPED }],
    };
    const output = formatPlan(plan);
    expect(output).not.toBeNull();
  });
});

describe("formatNarration", () => {
  it("returns null for null/missing narration", () => {
    expect(formatNarration(null)).toBeNull();
    expect(formatNarration({})).toBeNull();
  });

  it("formats narration text", () => {
    const result = { narration: "Reading config files" };
    const output = formatNarration(result);
    const plain = stripAnsi(output);
    expect(plain).toContain("[narrate]");
    expect(plain).toContain("Reading config files");
  });
});

describe("formatAnalysis", () => {
  it("returns null for null result", () => {
    expect(formatAnalysis(null)).toBeNull();
  });

  it("formats analysis with confidence and step", () => {
    const result = {
      planStepId: 2,
      confidence: 0.9,
      drift: false,
      driftReason: null,
    };
    const output = formatAnalysis(result);
    const plain = stripAnsi(output);
    expect(plain).toContain("[analysis]");
    expect(plain).toContain("step #2");
    expect(plain).toContain("90%");
  });

  it("shows drift warning with reason", () => {
    const result = {
      planStepId: 1,
      confidence: 0.4,
      drift: true,
      driftReason: "working on unrelated file",
    };
    const output = formatAnalysis(result);
    const plain = stripAnsi(output);
    expect(plain).toContain("[drift: working on unrelated file]");
  });

  it("handles missing planStepId", () => {
    const result = { planStepId: null, confidence: 0.7, drift: false };
    const output = formatAnalysis(result);
    const plain = stripAnsi(output);
    expect(plain).toContain("[analysis]");
    expect(plain).not.toContain("step #");
  });
});
