import { describe, it, expect, beforeEach } from "vitest";
import { LoopDetector } from "../src/loop-detector.js";

describe("LoopDetector", () => {
  let detector;

  beforeEach(() => {
    detector = new LoopDetector(3);
  });

  it("does not flag with only 2 writes and 1 error", () => {
    detector.push({ filePath: "a.js", isWrite: true, isError: false });
    detector.push({ filePath: "a.js", isWrite: false, isError: true });
    detector.push({ filePath: "a.js", isWrite: true, isError: false });

    expect(detector.getLoopingFiles()).toEqual([]);
  });

  it("detects write→error→write→error→write pattern", () => {
    const file = "src/index.js";
    detector.push({ filePath: file, isWrite: true, isError: false });
    detector.push({ filePath: file, isWrite: false, isError: true });
    detector.push({ filePath: file, isWrite: true, isError: false });
    detector.push({ filePath: file, isWrite: false, isError: true });
    detector.push({ filePath: file, isWrite: true, isError: false });

    expect(detector.getLoopingFiles()).toEqual([file]);
  });

  it("isolates different files", () => {
    // File A gets the full loop pattern.
    detector.push({ filePath: "a.js", isWrite: true, isError: false });
    detector.push({ filePath: "a.js", isWrite: false, isError: true });
    detector.push({ filePath: "a.js", isWrite: true, isError: false });
    detector.push({ filePath: "a.js", isWrite: false, isError: true });
    detector.push({ filePath: "a.js", isWrite: true, isError: false });

    // File B only gets 1 write.
    detector.push({ filePath: "b.js", isWrite: true, isError: false });

    expect(detector.getLoopingFiles()).toEqual(["a.js"]);
  });

  it("resets tracking for a file", () => {
    detector.push({ filePath: "a.js", isWrite: true, isError: false });
    detector.push({ filePath: "a.js", isWrite: false, isError: true });
    detector.push({ filePath: "a.js", isWrite: true, isError: false });
    detector.push({ filePath: "a.js", isWrite: false, isError: true });
    detector.push({ filePath: "a.js", isWrite: true, isError: false });

    detector.reset("a.js");
    expect(detector.getLoopingFiles()).toEqual([]);
  });

  it("consecutive writes without error break the sequence", () => {
    detector.push({ filePath: "a.js", isWrite: true, isError: false });
    detector.push({ filePath: "a.js", isWrite: false, isError: true });
    // Second write succeeds (followed by another write, not error).
    detector.push({ filePath: "a.js", isWrite: true, isError: false });
    detector.push({ filePath: "a.js", isWrite: true, isError: false }); // resets
    detector.push({ filePath: "a.js", isWrite: false, isError: true });
    detector.push({ filePath: "a.js", isWrite: true, isError: false });

    expect(detector.getLoopingFiles()).toEqual([]);
  });

  it("ignores entries with no filePath", () => {
    detector.push({ filePath: "", isWrite: true, isError: false });
    detector.push({ filePath: null, isWrite: true, isError: false });
    expect(detector.getLoopingFiles()).toEqual([]);
  });

  it("ignores entries that are neither write nor error", () => {
    detector.push({ filePath: "a.js", isWrite: false, isError: false });
    expect(detector.getLoopingFiles()).toEqual([]);
  });

  it("error without preceding write is ignored", () => {
    detector.push({ filePath: "a.js", isWrite: false, isError: true });
    detector.push({ filePath: "a.js", isWrite: true, isError: false });
    detector.push({ filePath: "a.js", isWrite: false, isError: true });
    detector.push({ filePath: "a.js", isWrite: true, isError: false });

    expect(detector.getLoopingFiles()).toEqual([]);
  });
});
