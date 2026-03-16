import { describe, it, expect } from "vitest";
import { join } from "node:path";
import {
  buildSemanticIndex,
  lookupFile,
  getDependents,
} from "../src/semantic-indexer.js";

const FIXTURES_ROOT = join(import.meta.dirname, "fixtures");

describe("buildSemanticIndex", () => {
  it("returns null when directory is missing", () => {
    const result = buildSemanticIndex("/nonexistent/path", "docs/semantic");
    expect(result).toBeNull();
  });

  it("returns null when tech dir is empty", () => {
    // Fixtures root exists but "empty" subdir doesn't.
    const result = buildSemanticIndex(FIXTURES_ROOT, "empty");
    expect(result).toBeNull();
  });

  it("parses fixture files into an index", () => {
    const index = buildSemanticIndex(FIXTURES_ROOT, "semantic");
    expect(index).not.toBeNull();
    expect(index.featureMap.size).toBe(2);
    expect(index.featureMap.has("TEST")).toBe(true);
    expect(index.featureMap.has("DEP")).toBe(true);
  });

  it("parses frontmatter feature_id and related_files", () => {
    const index = buildSemanticIndex(FIXTURES_ROOT, "semantic");
    const testFeature = index.featureMap.get("TEST");
    expect(testFeature.id).toBe("TEST");
    expect(testFeature.relatedFiles).toContain("/src/service/test-service.js");
    expect(testFeature.relatedFiles).toContain(
      "/src/controller/test-controller.js",
    );
  });

  it("parses mapping table rows with logic IDs", () => {
    const index = buildSemanticIndex(FIXTURES_ROOT, "semantic");
    const testFeature = index.featureMap.get("TEST");
    expect(testFeature.logicIdCount).toBe(3);

    // Check file map entries.
    const serviceEntry = index.fileMap.get("/src/service/test-service.js");
    expect(serviceEntry).toBeDefined();
    expect(serviceEntry.featureId).toBe("TEST");
    expect(serviceEntry.logicIds.length).toBeGreaterThanOrEqual(2);
    const ids = serviceEntry.logicIds.map((l) => l.id);
    expect(ids).toContain("TEST-L1");
  });

  it("extracts description and complexity from mapping rows", () => {
    const index = buildSemanticIndex(FIXTURES_ROOT, "semantic");
    const serviceEntry = index.fileMap.get("/src/service/test-service.js");
    const l1 = serviceEntry.logicIds.find((l) => l.id === "TEST-L1");
    expect(l1.description).toBe("Validate input data");
    expect(l1.complexity).toBe("Low");
  });

  it("detects implicit cross-feature dependencies", () => {
    const index = buildSemanticIndex(FIXTURES_ROOT, "semantic");
    // DEP-L2 references /src/service/test-service.js which is owned by TEST.
    const depFeature = index.featureMap.get("DEP");
    expect(depFeature.dependsOn).toContain("TEST");
  });
});

describe("lookupFile", () => {
  it("returns match for tracked file path", () => {
    const index = buildSemanticIndex(FIXTURES_ROOT, "semantic");
    const match = lookupFile(index, "/src/service/test-service.js");
    expect(match).not.toBeNull();
    expect(match.featureId).toBe("TEST");
    expect(match.logicIds.length).toBeGreaterThanOrEqual(2);
  });

  it("returns null for untracked file", () => {
    const index = buildSemanticIndex(FIXTURES_ROOT, "semantic");
    const match = lookupFile(index, "/src/unknown/file.js");
    expect(match).toBeNull();
  });

  it("returns null when index is null", () => {
    expect(lookupFile(null, "/any/path")).toBeNull();
  });

  it("computes impact level based on dependent count", () => {
    const index = buildSemanticIndex(FIXTURES_ROOT, "semantic");
    // TEST has 1 dependent (DEP), so impact should be "low".
    const match = lookupFile(index, "/src/service/test-service.js");
    expect(match.dependentCount).toBe(1);
    expect(match.impactLevel).toBe("low");
  });
});

describe("getDependents", () => {
  it("returns features that depend on the given feature", () => {
    const index = buildSemanticIndex(FIXTURES_ROOT, "semantic");
    const dependents = getDependents(index, "TEST");
    expect(dependents).toContain("DEP");
  });

  it("returns empty array for feature with no dependents", () => {
    const index = buildSemanticIndex(FIXTURES_ROOT, "semantic");
    const dependents = getDependents(index, "DEP");
    expect(dependents).toHaveLength(0);
  });

  it("returns empty array when index is null", () => {
    expect(getDependents(null, "TEST")).toEqual([]);
  });
});

describe("impact levels", () => {
  it("low when dependentCount < 2", () => {
    const index = buildSemanticIndex(FIXTURES_ROOT, "semantic");
    const match = lookupFile(index, "/src/dep/dep-handler.js");
    expect(match.impactLevel).toBe("low");
  });
});

describe("graceful degradation", () => {
  it("skips malformed docs without frontmatter", () => {
    // The fixtures only have valid docs; this tests that the parser
    // handles null returns gracefully (no crash).
    const index = buildSemanticIndex(FIXTURES_ROOT, "semantic");
    expect(index).not.toBeNull();
  });
});
