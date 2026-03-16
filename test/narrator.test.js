import { describe, it, expect, vi, beforeEach } from "vitest";
import { Narrator } from "../src/narrator.js";
import { PlanStatus } from "../src/constants.js";

// Mock narrate and analyze to avoid spawning real processes.
vi.mock("../src/summarizer.js", () => ({
  narrate: vi.fn(),
  analyze: vi.fn(),
}));

// Mock semantic-indexer to avoid file system reads.
vi.mock("../src/semantic-indexer.js", () => ({
  lookupFile: vi.fn(),
}));

import { narrate, analyze } from "../src/summarizer.js";
import { lookupFile } from "../src/semantic-indexer.js";

function makePlan(stepCount = 3) {
  return {
    steps: Array.from({ length: stepCount }, (_, i) => ({
      id: i + 1,
      text: `Step ${i + 1}`,
      status: PlanStatus.PENDING,
    })),
    extractedAt: new Date().toISOString(),
    source: "test",
  };
}

/** Wait for all microtasks/promises to settle. */
function flushPromises() {
  return new Promise((resolve) => {
    queueMicrotask(() => queueMicrotask(resolve));
  });
}

describe("Narrator", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // Use count-triggered batches (batchEventCount=1) so no timers needed.

  it("emits narration on every batch", async () => {
    narrate.mockResolvedValue({ narration: "Reading config files" });
    analyze.mockResolvedValue(null);

    const narrator = new Narrator(makePlan(), {
      batchEventCount: 1,
      batchTimeSec: 9999,
      analysisBatchInterval: 3,
    });
    const narrations = [];
    narrator.on("narration", (r) => narrations.push(r));

    narrator.pushEvent({ type: "user" });
    await flushPromises();

    expect(narrations).toHaveLength(1);
    expect(narrations[0].narration).toBe("Reading config files");

    narrator.stop();
  });

  it("emits analysis every Nth batch", async () => {
    narrate.mockResolvedValue({ narration: "Working" });
    analyze.mockResolvedValue({
      planStepId: 2,
      confidence: 0.8,
      drift: false,
      driftReason: null,
    });

    const narrator = new Narrator(makePlan(), {
      batchEventCount: 1,
      batchTimeSec: 9999,
      analysisBatchInterval: 3,
    });
    const analyses = [];
    narrator.on("analysis", (r) => analyses.push(r));

    // Push 3 batches. Analysis should fire on batch 3.
    for (let i = 0; i < 3; i++) {
      narrator.pushEvent({ type: "user" });
      await flushPromises();
    }

    expect(analyses).toHaveLength(1);
    expect(analyses[0].planStepId).toBe(2);

    narrator.stop();
  });

  it("emits analysis immediately on file_write batch", async () => {
    narrate.mockResolvedValue({ narration: "Writing file" });
    analyze.mockResolvedValue({
      planStepId: 1,
      confidence: 0.9,
      drift: false,
      driftReason: null,
    });

    const narrator = new Narrator(makePlan(), {
      batchEventCount: 1,
      batchTimeSec: 9999,
      analysisBatchInterval: 99, // High interval so only file_write triggers.
    });
    const analyses = [];
    narrator.on("analysis", (r) => analyses.push(r));

    // Push a file_write event (assistant with Write tool_use).
    narrator.pushEvent({
      type: "assistant",
      content: [{ type: "tool_use", name: "Write", id: "t1", input: {} }],
    });
    await flushPromises();

    expect(analyses).toHaveLength(1);

    narrator.stop();
  });

  it("advances plan steps from analysis (not narration)", async () => {
    narrate.mockResolvedValue({ narration: "Working on step 2" });
    analyze.mockResolvedValue({
      planStepId: 2,
      confidence: 0.8,
      drift: false,
      driftReason: null,
    });

    const narrator = new Narrator(makePlan(), {
      batchEventCount: 1,
      batchTimeSec: 9999,
      analysisBatchInterval: 1, // Every batch triggers analysis.
    });
    const planUpdates = [];
    narrator.on("plan-updated", (u) => planUpdates.push(u));

    narrator.pushEvent({ type: "user" });
    await flushPromises();

    expect(planUpdates.length).toBeGreaterThan(0);
    const latestPlan = planUpdates[planUpdates.length - 1].plan;
    expect(latestPlan.steps[0].status).toBe(PlanStatus.COMPLETED);
    expect(latestPlan.steps[1].status).toBe(PlanStatus.CURRENT);
    expect(latestPlan.steps[2].status).toBe(PlanStatus.PENDING);

    narrator.stop();
  });

  it("disables after 5 consecutive narration failures then retries", async () => {
    narrate.mockResolvedValue(null);

    const narrator = new Narrator(makePlan(), {
      batchEventCount: 1,
      batchTimeSec: 9999,
    });
    const disabled = [];
    narrator.on("disabled", (d) => disabled.push(d));

    for (let i = 0; i < 5; i++) {
      narrator.pushEvent({ type: "user", id: i });
      await flushPromises();
    }

    expect(disabled).toHaveLength(1);
    expect(disabled[0].reason).toContain("Summarizer disabled");
    expect(disabled[0].reason).toContain("Retrying in");
    expect(narrator.isDisabled).toBe(true);

    narrator.stop();
  });

  it("getPlanDisplay returns immutable copy", () => {
    const plan = makePlan();
    const narrator = new Narrator(plan, {});

    const display = narrator.getPlanDisplay();
    display.steps[0].status = PlanStatus.COMPLETED;

    const display2 = narrator.getPlanDisplay();
    expect(display2.steps[0].status).toBe(PlanStatus.PENDING);
  });

  it("works without a plan", async () => {
    narrate.mockResolvedValue({ narration: "No plan session" });

    const narrator = new Narrator(null, {
      batchEventCount: 1,
      batchTimeSec: 9999,
    });
    const narrations = [];
    narrator.on("narration", (r) => narrations.push(r));

    narrator.pushEvent({ type: "user" });
    await flushPromises();

    expect(narrations).toHaveLength(1);
    expect(narrator.currentStepId).toBeNull();

    narrator.stop();
  });

  it("emits catching-up when batch queued during in-flight", async () => {
    let resolveNarrate;
    narrate.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveNarrate = resolve;
        }),
    );

    const narrator = new Narrator(makePlan(), {
      batchEventCount: 1,
      batchTimeSec: 9999,
    });
    const catchingUp = [];
    narrator.on("catching-up", (c) => catchingUp.push(c));

    // First event triggers batch → in-flight.
    narrator.pushEvent({ type: "user" });
    await flushPromises();

    // Second event while first is in-flight → queued → catching-up.
    narrator.pushEvent({ type: "assistant" });
    await flushPromises();

    expect(catchingUp.length).toBeGreaterThanOrEqual(1);

    // Resolve to clean up.
    resolveNarrate({ narration: "done" });
    await flushPromises();

    narrator.stop();
  });

  it("ignores events after being disabled", async () => {
    narrate.mockResolvedValue(null);

    const narrator = new Narrator(makePlan(), {
      batchEventCount: 1,
      batchTimeSec: 9999,
    });

    // Disable via 5 failures.
    for (let i = 0; i < 5; i++) {
      narrator.pushEvent({ type: "user", id: i });
      await flushPromises();
    }

    expect(narrator.isDisabled).toBe(true);

    const callCountBefore = narrate.mock.calls.length;
    narrator.pushEvent({ type: "user", id: 99 });
    await flushPromises();

    // No new calls should have been made.
    expect(narrate.mock.calls.length).toBe(callCountBefore);

    narrator.stop();
  });

  it("emits semanticMatchRate in analysis events when index provided", async () => {
    narrate.mockResolvedValue({ narration: "Working" });
    analyze.mockResolvedValue({
      planStepId: 1,
      confidence: 0.8,
      drift: false,
      driftReason: null,
      semantic_match: true,
      impact_level: "medium",
    });
    lookupFile.mockReturnValue({
      featureId: "TEST",
      featureName: "TEST",
      logicIds: [{ id: "TEST-L1" }],
      dependentCount: 1,
      impactLevel: "low",
    });

    const fakeIndex = { fileMap: new Map(), featureMap: new Map() };
    const narrator = new Narrator(
      makePlan(),
      {
        batchEventCount: 1,
        batchTimeSec: 9999,
        analysisBatchInterval: 1,
      },
      fakeIndex,
    );
    const analyses = [];
    narrator.on("analysis", (r) => analyses.push(r));

    // Push file write event to trigger analysis with semantic context.
    narrator.pushEvent({
      type: "assistant",
      content: [
        {
          type: "tool_use",
          name: "Write",
          id: "t1",
          input: { file_path: "/src/test.js" },
        },
      ],
    });
    await flushPromises();

    expect(analyses).toHaveLength(1);
    expect(analyses[0]).toHaveProperty("semanticMatchRate");
    expect(typeof analyses[0].semanticMatchRate).toBe("number");

    narrator.stop();
  });

  it("works without semantic index (backward compat)", async () => {
    narrate.mockResolvedValue({ narration: "Working" });
    analyze.mockResolvedValue({
      planStepId: 1,
      confidence: 0.8,
      drift: false,
      driftReason: null,
    });

    const narrator = new Narrator(makePlan(), {
      batchEventCount: 1,
      batchTimeSec: 9999,
      analysisBatchInterval: 1,
    });
    const analyses = [];
    narrator.on("analysis", (r) => analyses.push(r));

    narrator.pushEvent({
      type: "assistant",
      content: [{ type: "tool_use", name: "Write", id: "t1", input: {} }],
    });
    await flushPromises();

    expect(analyses).toHaveLength(1);
    expect(analyses[0].semanticMatchRate).toBeNull();

    narrator.stop();
  });

  it("passes semantic context to analyze call", async () => {
    narrate.mockResolvedValue({ narration: "Working" });
    analyze.mockResolvedValue({
      planStepId: 1,
      confidence: 0.8,
      drift: false,
      driftReason: null,
      semantic_match: false,
      impact_level: "low",
    });
    lookupFile.mockReturnValue({
      featureId: "FEAT",
      featureName: "FEAT",
      logicIds: [{ id: "FEAT-L1" }],
      dependentCount: 0,
      impactLevel: "low",
    });

    const fakeIndex = { fileMap: new Map(), featureMap: new Map() };
    const narrator = new Narrator(
      makePlan(),
      {
        batchEventCount: 1,
        batchTimeSec: 9999,
        analysisBatchInterval: 1,
      },
      fakeIndex,
    );

    narrator.pushEvent({
      type: "assistant",
      content: [
        {
          type: "tool_use",
          name: "Edit",
          id: "t1",
          input: { file_path: "/src/foo.js" },
        },
      ],
    });
    await flushPromises();

    // analyze should have been called with semanticContext as 5th arg.
    expect(analyze).toHaveBeenCalled();
    const lastCall = analyze.mock.calls[analyze.mock.calls.length - 1];
    expect(lastCall[4]).not.toBeNull();
    expect(lastCall[4][0].featureId).toBe("FEAT");

    narrator.stop();
  });

  it("replacePlan replaces the plan and emits plan-updated", () => {
    const narrator = new Narrator(makePlan(2), {});
    const updates = [];
    narrator.on("plan-updated", (r) => updates.push(r));

    const newPlan = makePlan(4);
    narrator.replacePlan(newPlan);

    expect(updates).toHaveLength(1);
    expect(updates[0].plan.steps).toHaveLength(4);
    expect(narrator.getPlanDisplay().steps).toHaveLength(4);
    expect(narrator.getPlanDisplay().steps[0].status).toBe(PlanStatus.PENDING);

    narrator.stop();
  });

  it("replacePlan with null clears the plan", () => {
    const narrator = new Narrator(makePlan(), {});
    const updates = [];
    narrator.on("plan-updated", (r) => updates.push(r));

    narrator.replacePlan(null);

    expect(updates).toHaveLength(1);
    expect(updates[0].plan).toBeNull();
    expect(narrator.getPlanDisplay()).toBeNull();

    narrator.stop();
  });

  it("analysis failure does not disable narrator", async () => {
    narrate.mockResolvedValue({ narration: "Working" });
    analyze.mockResolvedValue(null); // Analysis fails.

    const narrator = new Narrator(makePlan(), {
      batchEventCount: 1,
      batchTimeSec: 9999,
      analysisBatchInterval: 1,
    });
    const disabled = [];
    narrator.on("disabled", (d) => disabled.push(d));

    for (let i = 0; i < 5; i++) {
      narrator.pushEvent({ type: "user", id: i });
      await flushPromises();
    }

    expect(disabled).toHaveLength(0);
    expect(narrator.isDisabled).toBe(false);

    narrator.stop();
  });
});
