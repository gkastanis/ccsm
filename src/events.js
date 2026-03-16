import { EventType, ProgressSubtype } from "./constants.js";

/**
 * Extract primary text content from user or assistant events.
 */
export function extractText(event) {
  if (!event) return null;

  if (event.type === EventType.USER) {
    const content = event.content;
    if (typeof content === "string") return content;
    if (Array.isArray(content)) {
      const textBlock = content.find((b) => b.type === "text");
      return textBlock?.text ?? null;
    }
    return null;
  }

  if (event.type === EventType.ASSISTANT) {
    const blocks = event.content;
    if (!Array.isArray(blocks)) return null;
    const textBlock = blocks.find((b) => b.type === "text");
    return textBlock?.text ?? null;
  }

  return null;
}

/**
 * Extract thinking text from assistant events.
 */
export function extractThinking(event) {
  if (!event || event.type !== EventType.ASSISTANT) return null;
  const blocks = event.content;
  if (!Array.isArray(blocks)) return null;
  const thinkingBlock = blocks.find((b) => b.type === "thinking");
  return thinkingBlock?.thinking ?? null;
}

/**
 * Extract tool_use blocks from assistant events.
 * Returns [{name, id, inputSummary}].
 */
export function extractToolUses(event) {
  if (!event || event.type !== EventType.ASSISTANT) return [];
  const blocks = event.content;
  if (!Array.isArray(blocks)) return [];

  return blocks
    .filter((b) => b.type === "tool_use")
    .map((b) => ({
      name: b.name,
      id: b.id,
      inputSummary: summarizeToolInput(b.name, b.input),
    }));
}

/**
 * Summarize tool input for display.
 */
function summarizeToolInput(name, input) {
  if (!input) return "";
  if (input.file_path) return input.file_path;
  if (input.command) return truncate(input.command, 80);
  if (input.pattern) return input.pattern;
  if (input.query) return truncate(input.query, 80);
  if (input.url) return input.url;
  return "";
}

/**
 * Extract token usage from assistant events.
 */
export function extractUsage(event) {
  if (!event || event.type !== EventType.ASSISTANT || !event.usage) return null;
  const u = event.usage;
  return {
    inputTokens: u.input_tokens ?? 0,
    outputTokens: u.output_tokens ?? 0,
    cacheRead: u.cache_read_input_tokens ?? 0,
  };
}

/**
 * Extract file paths from tool_use inputs.
 */
export function extractFilePaths(event) {
  if (!event || event.type !== EventType.ASSISTANT) return [];
  const tools = extractToolUses(event);
  const paths = [];
  for (const tool of tools) {
    const input = event.content.find((b) => b.id === tool.id)?.input;
    if (!input) continue;
    if (input.file_path) paths.push(input.file_path);
    if (input.path) paths.push(input.path);
    if (input.pattern && input.path)
      paths.push(`${input.path}/${input.pattern}`);
  }
  return paths;
}

/**
 * Produce a one-line human-readable summary of an event.
 */
export function summarize(event) {
  if (!event) return null;

  switch (event.type) {
    case EventType.USER: {
      const text = extractText(event);
      if (text) {
        // Strip leading XML tags (system reminders) and show clean text.
        const clean = text.replace(/^<[^>]+>[\s\S]*?<\/[^>]+>\s*/g, "").trim();
        const display = clean || text;
        return truncate(display, 120);
      }
      // Tool result only — extract meaningful content if available.
      const content = event.content;
      if (Array.isArray(content)) {
        const toolResult = content.find((b) => b.type === "tool_result");
        if (toolResult) {
          const resultText = extractToolResultText(toolResult);
          if (resultText) return truncate(`result: ${resultText}`, 120);
          return `tool_result for ${toolResult.tool_use_id ?? "unknown"}`;
        }
      }
      return "user message";
    }

    case EventType.ASSISTANT: {
      const tools = extractToolUses(event);
      if (tools.length > 0) {
        const parts = tools.map((t) => {
          if (t.inputSummary) return `${t.name}: ${t.inputSummary}`;
          return t.name;
        });
        return truncate(parts.join(", "), 120);
      }
      const text = extractText(event);
      if (text) return truncate(text, 120);
      // Thinking-only blocks.
      const thinking = extractThinking(event);
      if (thinking) return truncate(`thinking: ${thinking}`, 120);
      return "assistant response";
    }

    case EventType.PROGRESS: {
      const data = event._raw.data;
      if (!data) return "progress event";

      if (data.type === ProgressSubtype.BASH) {
        const elapsed = data.elapsedTimeSeconds ?? 0;
        const output = truncate(data.output?.trim() ?? "", 80);
        if (output) return `bash: ${output} (${elapsed}s)`;
        return `bash running... (${elapsed}s)`;
      }

      if (data.type === ProgressSubtype.HOOK) {
        return `hook: ${data.hookName ?? data.hookEvent ?? "unknown"}`;
      }

      if (data.type === ProgressSubtype.AGENT) {
        const prompt = data.prompt ? truncate(data.prompt, 80) : "";
        if (prompt) return `agent: ${prompt}`;

        // Extract nested tool calls from subagent assistant messages.
        const inner = data.message?.message?.content;
        if (Array.isArray(inner)) {
          const tools = inner
            .filter((b) => b.type === "tool_use")
            .map((b) => {
              const summary = summarizeToolInput(b.name, b.input);
              return summary ? `${b.name}: ${summary}` : b.name;
            });
          if (tools.length > 0) {
            return truncate(`agent: ${tools.join(", ")}`, 120);
          }
        }

        return `agent: ${data.agentId || "running"}`;
      }

      return `progress: ${data.type ?? "unknown"}`;
    }

    case EventType.SYSTEM: {
      if (event.subtype === "stop_hook_summary") {
        const count = event.hookInfos?.length ?? 0;
        return `stop hooks completed (${count} hooks)`;
      }
      return `system: ${event.subtype ?? "unknown"}`;
    }

    case EventType.FILE_HISTORY:
      return "file history snapshot";

    case EventType.LAST_PROMPT:
      return "last prompt snapshot";

    case EventType.QUEUE_OP:
      return `queue ${event.operation ?? "op"}: ${event.queueContent ?? ""}`;

    case EventType.UNKNOWN:
      return `unrecognized type "${event.rawType}"`;

    default:
      return "event";
  }
}

/**
 * Extract readable text from a tool_result block.
 * Handles both string content and array-of-text-blocks content.
 */
function extractToolResultText(toolResult) {
  const content = toolResult?.content;
  if (!content) return null;
  if (typeof content === "string") {
    // Try to parse JSON content for structured results.
    try {
      const parsed = JSON.parse(content);
      if (parsed?.content) return extractToolResultText(parsed);
    } catch {
      // Not JSON — use raw string.
    }
    const clean = content.replace(/<[^>]+>/g, "").trim();
    return clean || null;
  }
  if (Array.isArray(content)) {
    const textBlock = content.find((b) => b.type === "text");
    if (textBlock?.text) {
      // Take first meaningful line.
      const firstLine = textBlock.text
        .split("\n")
        .map((l) => l.trim())
        .find((l) => l.length > 0);
      return firstLine ?? null;
    }
  }
  return null;
}

function truncate(str, max) {
  if (str.length <= max) return str;
  return str.slice(0, max - 1) + "\u2026";
}
