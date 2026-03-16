import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DefaultConfig } from "./constants.js";

/** CCSM package root (one level up from src/). */
const PACKAGE_ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..");

/**
 * Deep-merge source into target (immutable — returns new object).
 */
function deepMerge(target, source) {
  const result = { ...target };
  for (const key of Object.keys(source)) {
    if (
      source[key] !== null &&
      typeof source[key] === "object" &&
      !Array.isArray(source[key]) &&
      typeof target[key] === "object" &&
      target[key] !== null
    ) {
      result[key] = deepMerge(target[key], source[key]);
    } else {
      result[key] = source[key];
    }
  }
  return result;
}

/**
 * Load config from ccsm.config.json at projectPath, merged with defaults.
 * Returns defaults when the file is missing or malformed.
 */
export function loadConfig(projectPath = PACKAGE_ROOT) {
  const filePath = join(projectPath, "ccsm.config.json");
  try {
    const raw = readFileSync(filePath, "utf-8");
    const user = JSON.parse(raw);
    return deepMerge(DefaultConfig, user);
  } catch {
    return { ...DefaultConfig };
  }
}

/**
 * Save a partial config patch to ccsm.config.json at projectPath.
 * Reads existing file (not defaults), deep-merges patch, writes atomically.
 * Returns the full resolved config (merged with defaults).
 */
export function saveConfig(projectPath = PACKAGE_ROOT, patch) {
  const filePath = join(projectPath, "ccsm.config.json");
  let existing = {};
  try {
    const raw = readFileSync(filePath, "utf-8");
    existing = JSON.parse(raw);
  } catch {
    // No existing file — start from empty.
  }

  const merged = deepMerge(existing, patch);
  const tmpPath = filePath + ".tmp";
  writeFileSync(tmpPath, JSON.stringify(merged, null, 2) + "\n", "utf-8");
  renameSync(tmpPath, filePath);

  return deepMerge(DefaultConfig, merged);
}
