import { describe, it, expect, beforeEach } from "vitest";
import { SessionState } from "../src/session-state.js";

describe("SessionState", () => {
  let state;

  beforeEach(() => {
    state = new SessionState({ feedHistory: 5, loopDetectionWrites: 3 });
  });

  it("returns correct snapshot shape", () => {
    const snap = state.getSnapshot();
    expect(snap).toHaveProperty("plan", null);
    expect(snap).toHaveProperty("feed");
    expect(snap).toHaveProperty("alerts");
    expect(snap).toHaveProperty("healthScore");
    expect(Array.isArray(snap.feed)).toBe(true);
    expect(Array.isArray(snap.alerts)).toBe(true);
    expect(typeof snap.healthScore).toBe("number");
  });

  it("caps feed at feedHistory size", () => {
    for (let i = 0; i < 10; i++) {
      state.pushEvent({
        eventType: "test",
        timestamp: new Date().toISOString(),
      });
    }
    expect(state.getSnapshot().feed).toHaveLength(5);
  });

  it("stores and retrieves plan", () => {
    const plan = { steps: [{ id: 1, text: "Do stuff", status: "pending" }] };
    state.setPlan(plan);
    expect(state.getSnapshot().plan).toEqual(plan);
  });

  it("pushNarration adds to feed", () => {
    state.pushNarration({ narration: "Working on tests" });
    const snap = state.getSnapshot();
    expect(snap.feed).toHaveLength(1);
    expect(snap.feed[0].narration).toBe("Working on tests");
    expect(snap.feed[0].eventType).toBe("narration");
  });

  it("pushAnalysis updates health score", () => {
    state.pushAnalysis({ confidence: 1.0, drift: false, driftReason: null });
    const snap = state.getSnapshot();
    // (1.0*0.6 + 1.0*0.4)*100 = 100.
    expect(snap.healthScore).toBe(100);
  });

  it("drift analysis creates amber alert", () => {
    state.pushAnalysis({
      confidence: 0.8,
      drift: true,
      driftReason: "off topic",
    });
    const alerts = state.getSnapshot().alerts;
    expect(alerts.some((a) => a.type === "drift")).toBe(true);
  });

  it("low confidence creates off_plan alert after 3 consecutive results", () => {
    // Single low result: no alert yet.
    state.pushAnalysis({ confidence: 0.3, drift: false });
    expect(state.getSnapshot().alerts.some((a) => a.type === "off_plan")).toBe(
      false,
    );

    // Two: still no alert.
    state.pushAnalysis({ confidence: 0.2, drift: false });
    expect(state.getSnapshot().alerts.some((a) => a.type === "off_plan")).toBe(
      false,
    );

    // Three consecutive: alert fires.
    state.pushAnalysis({ confidence: 0.15, drift: false });
    const alerts = state.getSnapshot().alerts;
    expect(alerts.some((a) => a.type === "off_plan")).toBe(true);
  });

  it("clears drift alert when drift is false", () => {
    state.pushAnalysis({ confidence: 0.8, drift: true, driftReason: "off" });
    expect(state.alerts.some((a) => a.type === "drift")).toBe(true);

    state.pushAnalysis({ confidence: 0.9, drift: false });
    expect(state.alerts.some((a) => a.type === "drift")).toBe(false);
  });

  it("snapshot includes semanticMatchRate and currentModule", () => {
    const snap = state.getSnapshot();
    expect(snap).toHaveProperty("semanticMatchRate", null);
    expect(snap).toHaveProperty("currentModule", null);
  });

  it("tracks semanticMatchRate from analysis results", () => {
    state.pushAnalysis({
      confidence: 0.8,
      drift: false,
      semanticMatchRate: 0.75,
    });
    expect(state.semanticMatchRate).toBe(0.75);
  });

  it("creates UNDOCUMENTED alert when semantic_match is false and hasFileWrite", () => {
    state.pushAnalysis({
      confidence: 0.8,
      drift: false,
      semantic_match: false,
      hasFileWrite: true,
      impact_level: "low",
    });
    const alerts = state.getSnapshot().alerts;
    expect(alerts.some((a) => a.type === "undocumented")).toBe(true);
  });

  it("creates HIGH_IMPACT alert when impact_level is high", () => {
    state.pushAnalysis({
      confidence: 0.8,
      drift: false,
      semantic_match: true,
      impact_level: "high",
    });
    const alerts = state.getSnapshot().alerts;
    expect(
      alerts.some((a) => a.type === "high_impact" && a.level === "orange"),
    ).toBe(true);
  });

  it("clears HIGH_IMPACT alert when impact drops", () => {
    state.pushAnalysis({ confidence: 0.8, drift: false, impact_level: "high" });
    expect(state.alerts.some((a) => a.type === "high_impact")).toBe(true);

    state.pushAnalysis({ confidence: 0.8, drift: false, impact_level: "low" });
    expect(state.alerts.some((a) => a.type === "high_impact")).toBe(false);
  });

  it("detects write loops and creates red alert", () => {
    const file = "src/broken.js";
    for (let i = 0; i < 3; i++) {
      state.pushEvent({ filePath: file, toolName: "Write", eventType: "tool" });
      if (i < 2) {
        state.pushEvent({ filePath: file, isError: true, eventType: "error" });
      }
    }
    const alerts = state.getSnapshot().alerts;
    expect(alerts.some((a) => a.type === "loop" && a.level === "red")).toBe(
      true,
    );
  });
});
