import ReactMarkdown from "react-markdown";

/**
 * Expanded detail view for a feed entry.
 * Renders full content based on event type.
 */
export default function DetailPane({ entry }) {
  const sections = buildSections(entry);

  if (sections.length === 0) {
    return (
      <div className="bg-gray-800/50 rounded-b px-3 py-2 text-xs border-t border-gray-700/50 text-gray-500 italic">
        No additional detail available.
      </div>
    );
  }

  return (
    <div className="bg-gray-800/50 rounded-b px-3 py-2 text-xs border-t border-gray-700/50 max-h-80 overflow-y-auto space-y-2">
      {sections.map((section, i) => (
        <Section key={i} label={section.label} type={section.type}>
          {section.content}
        </Section>
      ))}
    </div>
  );
}

function Section({ label, type, children }) {
  return (
    <div>
      <div className="text-gray-500 uppercase tracking-wider text-[10px] mb-1">
        {label}
      </div>
      {type === "markdown" ? (
        <div className="prose prose-invert prose-sm max-w-none text-gray-300 [&_p]:my-1 [&_pre]:bg-gray-900/50 [&_pre]:p-2 [&_pre]:rounded [&_code]:text-emerald-400 [&_li]:my-0">
          <ReactMarkdown>{children}</ReactMarkdown>
        </div>
      ) : type === "diff" ? (
        <DiffView content={children} />
      ) : type === "pre" ? (
        <pre className="whitespace-pre-wrap text-gray-400 bg-gray-900/50 p-2 rounded max-h-48 overflow-y-auto font-mono leading-relaxed">
          {children}
        </pre>
      ) : (
        <div className="text-gray-300">{children}</div>
      )}
    </div>
  );
}

/**
 * Renders a unified diff with colored +/- lines.
 * Accepts either a pre-built diff string or { old, new, filePath } object.
 */
function DiffView({ content }) {
  const lines =
    typeof content === "string"
      ? content.split("\n")
      : buildUnifiedDiff(content.old, content.new);

  return (
    <pre className="whitespace-pre-wrap bg-gray-900/50 p-2 rounded max-h-48 overflow-y-auto font-mono text-[11px] leading-relaxed">
      {lines.map((line, i) => (
        <DiffLine key={i} line={line} />
      ))}
    </pre>
  );
}

function DiffLine({ line }) {
  if (line.startsWith("@@")) {
    return <div className="text-cyan-400">{line}</div>;
  }
  if (line.startsWith("---") || line.startsWith("+++")) {
    return <div className="text-gray-500 font-bold">{line}</div>;
  }
  if (line.startsWith("-")) {
    return <div className="text-red-400 bg-red-500/10">{line}</div>;
  }
  if (line.startsWith("+")) {
    return <div className="text-green-400 bg-green-500/10">{line}</div>;
  }
  return <div className="text-gray-400">{line}</div>;
}

/**
 * Build a simple unified diff from old/new strings.
 * Shows removed lines prefixed with - and added lines prefixed with +.
 */
function buildUnifiedDiff(oldStr, newStr) {
  const oldLines = (oldStr ?? "").split("\n");
  const newLines = (newStr ?? "").split("\n");
  const result = [];

  // Find common prefix and suffix for minimal context.
  let prefixLen = 0;
  while (
    prefixLen < oldLines.length &&
    prefixLen < newLines.length &&
    oldLines[prefixLen] === newLines[prefixLen]
  ) {
    prefixLen++;
  }

  let oldSuffix = oldLines.length;
  let newSuffix = newLines.length;
  while (
    oldSuffix > prefixLen &&
    newSuffix > prefixLen &&
    oldLines[oldSuffix - 1] === newLines[newSuffix - 1]
  ) {
    oldSuffix--;
    newSuffix--;
  }

  // Show up to 2 context lines before the change.
  const ctxStart = Math.max(0, prefixLen - 2);
  for (let i = ctxStart; i < prefixLen; i++) {
    result.push(` ${oldLines[i]}`);
  }

  // Removed lines.
  for (let i = prefixLen; i < oldSuffix; i++) {
    result.push(`-${oldLines[i]}`);
  }

  // Added lines.
  for (let i = prefixLen; i < newSuffix; i++) {
    result.push(`+${newLines[i]}`);
  }

  // Show up to 2 context lines after the change.
  const ctxEnd = Math.min(oldLines.length, oldSuffix + 2);
  for (let i = oldSuffix; i < ctxEnd; i++) {
    result.push(` ${oldLines[i]}`);
  }

  return result;
}

function buildSections(entry) {
  const sections = [];
  const { eventType, content, usage, progressData } = entry;

  if (eventType === "assistant") {
    buildAssistantSections(content, usage, sections);
  } else if (eventType === "user") {
    buildUserSections(content, sections);
  } else if (eventType === "progress") {
    buildProgressSections(progressData, sections);
  }

  return sections;
}

function buildAssistantSections(content, usage, sections) {
  if (!Array.isArray(content)) return;

  // Thinking blocks.
  const thinkingBlocks = content.filter((b) => b.type === "thinking");
  for (const block of thinkingBlocks) {
    if (block.thinking) {
      sections.push({
        label: "Thinking",
        type: "pre",
        content: block.thinking,
      });
    }
  }

  // Text blocks — render as markdown.
  const textBlocks = content.filter((b) => b.type === "text");
  for (const block of textBlocks) {
    if (block.text) {
      sections.push({
        label: "Response",
        type: "markdown",
        content: block.text,
      });
    }
  }

  // Tool use blocks.
  const toolBlocks = content.filter((b) => b.type === "tool_use");
  for (const block of toolBlocks) {
    if (block.name === "Edit" && block.input?.old_string != null) {
      // Render Edit tool as a diff view.
      const fileLabel = block.input.file_path
        ? block.input.file_path.split("/").slice(-2).join("/")
        : "file";
      sections.push({
        label: `Edit: ${fileLabel}`,
        type: "diff",
        content: { old: block.input.old_string, new: block.input.new_string },
      });
    } else if (block.name === "Write" && block.input?.file_path) {
      // Write tool — show file path + truncated content preview.
      const preview = block.input.content
        ? block.input.content.slice(0, 500) +
          (block.input.content.length > 500 ? "\n..." : "")
        : "no content";
      sections.push({
        label: `Write: ${block.input.file_path.split("/").slice(-2).join("/")}`,
        type: "pre",
        content: preview,
      });
    } else {
      const inputStr = block.input
        ? JSON.stringify(block.input, null, 2)
        : "no input";
      sections.push({
        label: `Tool: ${block.name}`,
        type: "pre",
        content: inputStr,
      });
    }
  }

  // Token usage.
  if (usage) {
    const parts = [];
    if (usage.input_tokens)
      parts.push(`In: ${usage.input_tokens.toLocaleString()}`);
    if (usage.output_tokens)
      parts.push(`Out: ${usage.output_tokens.toLocaleString()}`);
    if (usage.cache_read_input_tokens)
      parts.push(`Cache: ${usage.cache_read_input_tokens.toLocaleString()}`);
    if (parts.length > 0) {
      sections.push({
        label: "Token Usage",
        type: "text",
        content: parts.join("  ·  "),
      });
    }
  }
}

function buildUserSections(content, sections) {
  if (!content) return;

  // String content.
  if (typeof content === "string") {
    const cleaned = stripXmlTags(content);
    if (cleaned) {
      sections.push({ label: "Message", type: "markdown", content: cleaned });
    }
    return;
  }

  if (!Array.isArray(content)) return;

  // Text blocks.
  const textBlocks = content.filter((b) => b.type === "text");
  for (const block of textBlocks) {
    if (block.text) {
      const cleaned = stripXmlTags(block.text);
      if (cleaned) {
        sections.push({ label: "Message", type: "markdown", content: cleaned });
      }
    }
  }

  // Tool result blocks.
  const resultBlocks = content.filter((b) => b.type === "tool_result");
  for (const block of resultBlocks) {
    const resultText = extractResultContent(block);
    if (resultText) {
      sections.push({ label: "Tool Result", type: "pre", content: resultText });
    }
  }
}

function buildProgressSections(data, sections) {
  if (!data) return;

  if (data.output) {
    const isDiff = looksLikeDiff(data.output);
    sections.push({
      label: "Output",
      type: isDiff ? "diff" : "pre",
      content: data.output,
    });
  }

  if (data.prompt) {
    sections.push({ label: "Agent Prompt", type: "pre", content: data.prompt });
  }

  if (data.elapsedTimeSeconds != null) {
    sections.push({
      label: "Elapsed",
      type: "text",
      content: `${data.elapsedTimeSeconds}s`,
    });
  }
}

/**
 * Heuristic: does this text look like a unified diff?
 * Checks for lines starting with +/- and @@ hunks.
 */
function looksLikeDiff(text) {
  const lines = text.split("\n").slice(0, 30);
  let diffMarkers = 0;
  for (const line of lines) {
    if (
      line.startsWith("@@") ||
      line.startsWith("diff --") ||
      line.startsWith("--- ") ||
      line.startsWith("+++ ")
    ) {
      diffMarkers++;
    }
  }
  return diffMarkers >= 2;
}

/**
 * Strip XML-like tags (system reminders) from user messages.
 */
function stripXmlTags(text) {
  return text.replace(/<[^>]+>[\s\S]*?<\/[^>]+>/g, "").trim();
}

/**
 * Extract readable content from a tool_result block.
 */
function extractResultContent(block) {
  const c = block?.content;
  if (!c) return null;
  if (typeof c === "string") return c;
  if (Array.isArray(c)) {
    const textBlock = c.find((b) => b.type === "text");
    return textBlock?.text ?? null;
  }
  return null;
}
