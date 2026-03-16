import { describe, it, expect } from "vitest";
import {
  buildNarrationPrompt,
  buildAnalysisPrompt,
  parseNarrationResponse,
  parseAnalysisResponse,
} from "../src/summarizer.js";
import { PlanStatus } from "../src/constants.js";

const mockBatch = {
  events: [
    { type: "user", content: "Hello", timestamp: "2026-03-04T10:00:00Z" },
  ],
  sequence: 1,
  timestamp: "2026-03-04T10:00:15Z",
};

describe("buildNarrationPrompt", () => {
  it("includes event summaries", () => {
    const prompt = buildNarrationPrompt(mockBatch);
    expect(prompt).toContain("Events:");
  });

  it("requests narration JSON format", () => {
    const prompt = buildNarrationPrompt(mockBatch);
    expect(prompt).toContain('"narration"');
  });

  it("does not include plan context", () => {
    const prompt = buildNarrationPrompt(mockBatch);
    expect(prompt).not.toContain("plan step");
    expect(prompt).not.toContain("confidence");
  });
});

describe("buildAnalysisPrompt", () => {
  const plan = {
    steps: [{ id: 1, text: "Create module", status: PlanStatus.CURRENT }],
  };

  it("includes plan context when provided", () => {
    const prompt = buildAnalysisPrompt(mockBatch, plan, 1);
    expect(prompt).toContain("Current plan step: #1");
    expect(prompt).toContain("Create module");
  });

  it("omits plan context when plan is null", () => {
    const prompt = buildAnalysisPrompt(mockBatch, null, null);
    expect(prompt).not.toContain("Current plan step");
  });

  it("requests analysis JSON format", () => {
    const prompt = buildAnalysisPrompt(mockBatch, plan, 1);
    expect(prompt).toContain('"planStepId"');
    expect(prompt).toContain('"confidence"');
    expect(prompt).toContain('"drift"');
    expect(prompt).toContain('"driftReason"');
  });

  it("includes event summaries", () => {
    const prompt = buildAnalysisPrompt(mockBatch, plan, 1);
    expect(prompt).toContain("Events:");
  });

  it("includes semantic context when provided", () => {
    const semanticContext = [
      {
        featureId: "TEST",
        logicIds: [{ id: "TEST-L1" }],
        dependentCount: 3,
        impactLevel: "medium",
      },
    ];
    const prompt = buildAnalysisPrompt(mockBatch, plan, 1, semanticContext);
    expect(prompt).toContain("Semantic context:");
    expect(prompt).toContain("TEST");
    expect(prompt).toContain("TEST-L1");
  });

  it("omits semantic context when null", () => {
    const prompt = buildAnalysisPrompt(mockBatch, plan, 1, null);
    expect(prompt).not.toContain("Semantic context:");
  });

  it("requests semantic fields in response schema", () => {
    const prompt = buildAnalysisPrompt(mockBatch, plan, 1);
    expect(prompt).toContain('"semantic_match"');
    expect(prompt).toContain('"impact_level"');
  });
});

describe("parseNarrationResponse", () => {
  it("parses valid JSON response", () => {
    const input = '{"narration":"Reading config files"}';
    const result = parseNarrationResponse(input);
    expect(result.narration).toBe("Reading config files");
  });

  it("parses fenced JSON response", () => {
    const input = 'Here:\n```json\n{"narration":"Working on tests"}\n```';
    const result = parseNarrationResponse(input);
    expect(result.narration).toBe("Working on tests");
  });

  it("returns null for non-JSON response", () => {
    expect(parseNarrationResponse("I cannot summarize this.")).toBeNull();
  });

  it("returns null for JSON without narration field", () => {
    expect(parseNarrationResponse('{"summary":"bar"}')).toBeNull();
  });

  it("returns null for empty input", () => {
    expect(parseNarrationResponse("")).toBeNull();
  });

  it("handles JSON with extra whitespace", () => {
    const input = '  \n  {"narration":"Padded"}  \n  ';
    const result = parseNarrationResponse(input);
    expect(result.narration).toBe("Padded");
  });
});

describe("parseAnalysisResponse", () => {
  it("parses valid analysis response", () => {
    const input =
      '{"planStepId":2,"confidence":0.9,"drift":false,"driftReason":null}';
    const result = parseAnalysisResponse(input);
    expect(result.planStepId).toBe(2);
    expect(result.confidence).toBe(0.9);
    expect(result.drift).toBe(false);
    expect(result.driftReason).toBeNull();
  });

  it("fills in defaults for missing fields", () => {
    const input = '{"confidence":0.7}';
    const result = parseAnalysisResponse(input);
    expect(result.planStepId).toBeNull();
    expect(result.drift).toBe(false);
    expect(result.driftReason).toBeNull();
  });

  it("parses fenced analysis response", () => {
    const input =
      '```json\n{"planStepId":1,"confidence":0.85,"drift":true,"driftReason":"off topic"}\n```';
    const result = parseAnalysisResponse(input);
    expect(result.drift).toBe(true);
    expect(result.driftReason).toBe("off topic");
  });

  it("returns null for non-JSON", () => {
    expect(parseAnalysisResponse("no json here")).toBeNull();
  });

  it("returns null for JSON without confidence field", () => {
    expect(parseAnalysisResponse('{"narration":"foo"}')).toBeNull();
  });

  it("adds semantic defaults when fields are missing", () => {
    const input =
      '{"planStepId":1,"confidence":0.9,"drift":false,"driftReason":null}';
    const result = parseAnalysisResponse(input);
    expect(result.semantic_match).toBe(false);
    expect(result.impact_level).toBe("low");
  });

  it("preserves semantic fields when present", () => {
    const input =
      '{"confidence":0.8,"drift":false,"semantic_match":true,"impact_level":"high"}';
    const result = parseAnalysisResponse(input);
    expect(result.semantic_match).toBe(true);
    expect(result.impact_level).toBe("high");
  });
});
