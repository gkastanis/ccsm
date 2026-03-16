import { describe, it, expect } from "vitest";
import { computeHealthScore } from "../src/health-calculator.js";

describe("computeHealthScore", () => {
  it("returns 0 for empty cycles", () => {
    expect(computeHealthScore([])).toBe(0);
    expect(computeHealthScore(null)).toBe(0);
  });

  it("returns 100 for perfect cycles", () => {
    const cycles = Array.from({ length: 5 }, () => ({
      confidence: 1.0,
      driftFree: true,
    }));
    expect(computeHealthScore(cycles)).toBe(100);
  });

  it("applies formula correctly for mixed cycles", () => {
    const cycles = [
      { confidence: 0.8, driftFree: true },
      { confidence: 0.6, driftFree: false },
      { confidence: 0.7, driftFree: true },
      { confidence: 0.9, driftFree: false },
    ];
    // avg confidence = (0.8+0.6+0.7+0.9)/4 = 0.75
    // driftFreeRate = 2/4 = 0.5
    // (0.75*0.6 + 0.5*0.4)*100 = (0.45+0.20)*100 = 65
    expect(computeHealthScore(cycles)).toBe(65);
  });

  it("uses only the last windowSize cycles", () => {
    const old = Array.from({ length: 15 }, () => ({
      confidence: 0.1,
      driftFree: false,
    }));
    const recent = Array.from({ length: 10 }, () => ({
      confidence: 1.0,
      driftFree: true,
    }));
    expect(computeHealthScore([...old, ...recent], 10)).toBe(100);
  });

  it("handles fewer cycles than windowSize", () => {
    const cycles = [{ confidence: 0.5, driftFree: false }];
    // (0.5*0.6 + 0*0.4)*100 = 30
    expect(computeHealthScore(cycles, 10)).toBe(30);
  });

  it("rounds to nearest integer", () => {
    const cycles = [
      { confidence: 0.33, driftFree: true },
      { confidence: 0.67, driftFree: false },
    ];
    // avg confidence = 0.5, driftFreeRate = 0.5
    // (0.5*0.6 + 0.5*0.4)*100 = 50
    expect(computeHealthScore(cycles)).toBe(50);
  });

  it("uses three-factor formula when semanticMatchRate is provided", () => {
    const cycles = [{ confidence: 1.0, driftFree: true }];
    // (1.0*0.4 + 0.8*0.3 + 1.0*0.3)*100 = (0.4+0.24+0.3)*100 = 94
    expect(computeHealthScore(cycles, 10, 0.8)).toBe(94);
  });

  it("uses two-factor formula when semanticMatchRate is null", () => {
    const cycles = [{ confidence: 1.0, driftFree: true }];
    // (1.0*0.6 + 1.0*0.4)*100 = 100
    expect(computeHealthScore(cycles, 10, null)).toBe(100);
  });

  it("handles zero semanticMatchRate", () => {
    const cycles = [{ confidence: 1.0, driftFree: true }];
    // (1.0*0.4 + 0*0.3 + 1.0*0.3)*100 = 70
    expect(computeHealthScore(cycles, 10, 0)).toBe(70);
  });

  it("three-factor formula with mixed cycles", () => {
    const cycles = [
      { confidence: 0.8, driftFree: true },
      { confidence: 0.6, driftFree: false },
    ];
    // avg confidence = 0.7, driftFreeRate = 0.5, semanticMatchRate = 0.5
    // (0.7*0.4 + 0.5*0.3 + 0.5*0.3)*100 = (0.28+0.15+0.15)*100 = 58
    expect(computeHealthScore(cycles, 10, 0.5)).toBe(58);
  });
});
