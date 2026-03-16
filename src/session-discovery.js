import { readdir, stat, open } from "node:fs/promises";
import { join, basename } from "node:path";
import { homedir } from "node:os";

/**
 * Discover JSONL session files across all Claude Code projects.
 * Returns sessions sorted by modification time (newest first).
 */
export async function discoverSessions(baseDir) {
  const resolved = baseDir.replace(/^~/, homedir());
  const sessions = [];

  let projectDirs;
  try {
    projectDirs = await readdir(resolved);
  } catch {
    return [];
  }

  for (const dirName of projectDirs) {
    const projectDir = join(resolved, dirName);
    let dirStat;
    try {
      dirStat = await stat(projectDir);
    } catch {
      continue;
    }
    if (!dirStat.isDirectory()) continue;

    let entries;
    try {
      entries = await readdir(projectDir);
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (!entry.endsWith(".jsonl")) continue;
      // Exclude subagent dirs (they contain JSONL too).
      const filePath = join(projectDir, entry);
      let fileStat;
      try {
        fileStat = await stat(filePath);
      } catch {
        continue;
      }
      if (!fileStat.isFile()) continue;

      const sessionId = entry.replace(".jsonl", "");
      const title = await extractSessionTitle(filePath);
      sessions.push({
        path: filePath,
        sessionId,
        title,
        projectHash: dirName,
        projectName: deriveProjectName(dirName),
        lastModified: fileStat.mtime,
        sizeBytes: fileStat.size,
      });
    }
  }

  sessions.sort((a, b) => b.lastModified - a.lastModified);
  return sessions.slice(0, 10);
}

/**
 * Extract a title from the first user message in a session file.
 * Reads the first 64KB and scans up to 20 lines for a user-type event.
 */
async function extractSessionTitle(filePath) {
  let fh;
  try {
    fh = await open(filePath, "r");
    const buf = Buffer.alloc(65536);
    const { bytesRead } = await fh.read(buf, 0, 65536, 0);
    if (bytesRead === 0) return null;

    const chunk = buf.toString("utf8", 0, bytesRead);
    const lines = chunk.split("\n").slice(0, 20);

    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const event = JSON.parse(line);
        if (event.type !== "user" || !event.message) continue;
        const content = event.message.content;
        if (typeof content !== "string" || !content.trim()) continue;
        // Take first meaningful line, skip system/hook preamble.
        const firstLine = content
          .split("\n")
          .map((l) => l.trim())
          .find((l) => l.length > 0 && !l.startsWith("<"));
        if (!firstLine) continue;
        return firstLine.length > 80
          ? firstLine.slice(0, 77) + "..."
          : firstLine;
      } catch {
        continue;
      }
    }
  } catch {
    // File unreadable — no title.
  } finally {
    await fh?.close();
  }
  return null;
}

/**
 * Derive human-readable project name from hash directory name.
 * e.g. "-home-zorz-sites-timan" -> "timan"
 */
function deriveProjectName(hash) {
  const parts = hash.split("-").filter(Boolean);
  return parts.at(-1) ?? hash;
}
