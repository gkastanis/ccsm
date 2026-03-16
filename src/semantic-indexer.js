import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, resolve, normalize } from "node:path";

/**
 * Build an in-memory semantic index from docs/semantic/tech/*.md files.
 *
 * @param {string} projectRoot - Absolute path to the project root.
 * @param {string} semanticDocsPath - Relative path to semantic docs dir (e.g. "docs/semantic").
 * @returns {SemanticIndex|null} Index or null if no docs found.
 */
export function buildSemanticIndex(
  projectRoot,
  semanticDocsPath = "docs/semantic",
) {
  const absRoot = resolve(projectRoot);
  const techDir = join(absRoot, semanticDocsPath, "tech");

  if (!existsSync(techDir)) return null;

  let mdFiles;
  try {
    mdFiles = readdirSync(techDir).filter((f) => f.endsWith(".md"));
  } catch {
    return null;
  }

  if (mdFiles.length === 0) return null;

  // First pass: parse all docs.
  const parsedDocs = [];
  for (const filename of mdFiles) {
    const content = readFileSync(join(techDir, filename), "utf-8");
    const parsed = parseSemanticDoc(content);
    if (parsed) parsedDocs.push(parsed);
  }

  if (parsedDocs.length === 0) return null;

  // Build ownership map: which feature owns each file (from related_files frontmatter).
  const ownershipMap = new Map();
  for (const doc of parsedDocs) {
    for (const relFile of doc.relatedFiles) {
      const normalizedRelFile = normalizePath(relFile);
      // First declaration wins.
      if (!ownershipMap.has(normalizedRelFile)) {
        ownershipMap.set(normalizedRelFile, doc.featureId);
      }
    }
  }

  // Build fileMap: path → { featureId (owner), featureName, logicIds[] }.
  const fileMap = new Map();
  for (const doc of parsedDocs) {
    for (const lid of doc.logicIds) {
      const normalizedPath = normalizePath(lid.filePath);
      const existing = fileMap.get(normalizedPath);
      // The featureId for the fileMap entry is the OWNER (from related_files), not the referencing feature.
      const owner = ownershipMap.get(normalizedPath) ?? doc.featureId;
      if (existing) {
        existing.logicIds.push({
          id: lid.id,
          description: lid.description,
          complexity: lid.complexity,
        });
      } else {
        fileMap.set(normalizedPath, {
          featureId: owner,
          featureName: owner,
          logicIds: [{
            id: lid.id,
            description: lid.description,
            complexity: lid.complexity,
          }],
        });
      }
    }
  }

  // Build featureMap and compute dependencies.
  const featureMap = new Map();
  for (const doc of parsedDocs) {
    const dependsOn = [];

    // A feature depends on another if its mapping table references
    // a file owned by that other feature.
    for (const lid of doc.logicIds) {
      const normalizedPath = normalizePath(lid.filePath);
      const owner = ownershipMap.get(normalizedPath);
      if (owner && owner !== doc.featureId && !dependsOn.includes(owner)) {
        dependsOn.push(owner);
      }
    }

    featureMap.set(doc.featureId, {
      id: doc.featureId,
      name: doc.featureId,
      relatedFiles: doc.relatedFiles.map((f) => normalizePath(f)),
      dependsOn,
      logicIdCount: doc.logicIds.length,
    });
  }

  return { fileMap, featureMap, projectRoot: absRoot };
}

/**
 * Look up a file in the semantic index.
 *
 * @param {SemanticIndex} index
 * @param {string} absoluteFilePath
 * @returns {SemanticMatch|null}
 */
export function lookupFile(index, absoluteFilePath) {
  if (!index) return null;

  const normalized = normalizePath(absoluteFilePath);
  let entry = index.fileMap.get(normalized);

  if (!entry) {
    // Strip project root prefix.
    const relative = stripPrefix(normalized, normalizePath(index.projectRoot));
    entry = index.fileMap.get(relative);
  }

  if (!entry) return null;

  const dependentCount = countDependents(index, entry.featureId);

  return {
    featureId: entry.featureId,
    featureName: entry.featureName,
    logicIds: entry.logicIds,
    dependentCount,
    impactLevel:
      dependentCount >= 4 ? "high" : dependentCount >= 2 ? "medium" : "low",
  };
}

/**
 * Get feature IDs that depend on the given feature.
 *
 * @param {SemanticIndex} index
 * @param {string} featureId
 * @returns {string[]}
 */
export function getDependents(index, featureId) {
  if (!index) return [];

  const dependents = [];
  for (const [id, feature] of index.featureMap) {
    if (id === featureId) continue;
    if (feature.dependsOn.includes(featureId)) {
      dependents.push(id);
    }
  }
  return dependents;
}

/**
 * Count how many features depend on the given feature.
 */
function countDependents(index, featureId) {
  return getDependents(index, featureId).length;
}

/**
 * Parse a semantic doc file content.
 * Extracts YAML frontmatter (feature_id, related_files) and mapping table rows.
 */
function parseSemanticDoc(content) {
  const frontmatterMatch = content.match(/^---\s*\n([\s\S]*?)\n---/);
  if (!frontmatterMatch) return null;

  const frontmatter = frontmatterMatch[1];

  const featureIdMatch = frontmatter.match(/feature_id:\s*(\S+)/);
  if (!featureIdMatch) return null;
  const featureId = featureIdMatch[1];

  // Extract related_files.
  const relatedFiles = [];
  const relatedFilesMatch = frontmatter.match(
    /related_files:\s*\n((?:\s+-\s+.+\n?)*)/,
  );
  if (relatedFilesMatch) {
    const lines = relatedFilesMatch[1].split("\n");
    for (const line of lines) {
      const fileMatch = line.match(/^\s+-\s+(.+)/);
      if (fileMatch) {
        relatedFiles.push(fileMatch[1].trim());
      }
    }
  }

  // Extract mapping table rows.
  const logicIds = [];
  const tableMatch = content.match(
    /\|\s*Logic ID\s*\|.*\n\|[\s:|-]+\|\n((?:\|.*\n?)*)/i,
  );
  if (tableMatch) {
    const rows = tableMatch[1]
      .split("\n")
      .filter((r) => r.trim().startsWith("|"));
    for (const row of rows) {
      const cells = row
        .split("|")
        .map((c) => c.trim())
        .filter(Boolean);
      if (cells.length < 5) continue;

      const idMatch = cells[0].match(/\[([^\]]+)\]/);
      if (!idMatch) continue;

      logicIds.push({
        id: idMatch[1],
        description: cells[1],
        filePath: stripBackticks(cells[3]),
        complexity: cells[5] ?? "Medium",
      });
    }
  }

  return { featureId, relatedFiles, logicIds };
}

/**
 * Normalize a file path for consistent lookup.
 */
function normalizePath(p) {
  return normalize(p).replace(/\\/g, "/");
}

/**
 * Strip markdown backticks from a string.
 */
function stripBackticks(str) {
  return str.replace(/^`|`$/g, "");
}

/**
 * Strip a prefix from a path if present.
 */
function stripPrefix(path, prefix) {
  const normalPath = path.startsWith("/") ? path : `/${path}`;
  const normalPrefix = prefix.endsWith("/") ? prefix : `${prefix}/`;
  if (normalPath.startsWith(normalPrefix)) {
    return normalPath.slice(normalPrefix.length - 1);
  }
  return normalPath;
}
