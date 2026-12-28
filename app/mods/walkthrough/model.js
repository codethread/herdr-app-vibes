// A link chooses an existing local capture. It never supplies file paths or commands.
export function destination(url) {
  const match = /^https:\/\/walk\.localhost\/([a-f0-9]{16})\/(herdr|nvim|zed)$/.exec(url);
  return match && { key: match[1], viewer: match[2] };
}

export function liveSource(origin, terminals) {
  return origin && terminals.find(t => t.state === "live" &&
    t.address === origin.terminal && t.created_ms === origin.created);
}

// TextView lays out one literal block at its wrapped height. Keep any Markdown
// in the capture (including a closing fence) inside that block.
export function snippet(step) {
  const { code, path } = step;
  let length = 3;
  for (const m of code.matchAll(/^ {0,3}(~{3,})[ \t]*$/gm))
    length = Math.max(length, m[1].length + 1);
  const fence = "~".repeat(length), offset = length + 1;
  const markdown = fence + "\n" + code + "\n" + fence;
  const highlights = [];
  // TextView exposes background accents. Bound the range work for large captures.
  if (code.length <= 8192 && !/\.(md|txt|rst)$/i.test(path)) {
    const tokens = /\/\/.*|#.*|-- .*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:as|async|await|break|case|catch|class|const|continue|def|else|export|fn|for|from|func|function|if|import|in|let|match|new|return|struct|switch|throw|try|type|var|while|yield)\b/g;
    for (const m of code.matchAll(tokens)) {
      if (/^[#/-]/.test(m[0])) continue;
      const start = offset + m.index;
      highlights.push({ start, end: start + m[0].length, color: /^['"]/.test(m[0]) ? "ansi2" : "ansi5" });
      if (highlights.length === 128) break;
    }
  }
  return { markdown, offset, highlights };
}

// TextView reports UTF-16 offsets into the Markdown. Select-all includes the fences.
export function snippetRange(block, range) {
  if (!range) return null;
  const start = Math.max(0, range.start - block.offset);
  const end = Math.min(block.markdown.length - 2 * block.offset, range.end - block.offset);
  return start < end ? { start, end } : null;
}

// EditorState uses UTF-16 offsets, like JS strings. Refuse to select relocated code.
export function sourceRange(text, step) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  if (step.end > lines.length || lines.slice(step.start - 1, step.end).join("\n") !== step.code) return null;
  const start = lines.slice(0, step.start - 1).reduce((n, line) => n + line.length + 1, 0);
  return { value: lines.join("\n"), selection: { start, end: start + step.code.length } };
}

// Bring the actual selection back into the conversation, without sending any input.
export function reference(walk, i, selection) {
  const step = walk.steps[i];
  let { start, end, why } = step;
  if (selection && selection.start < selection.end) {
    const quote = step.code.slice(selection.start, selection.end).replace(/\n$/, "");
    start += step.code.slice(0, selection.start).split("\n").length - 1;
    end = start + quote.split("\n").length - 1;
    why = quote;
  }
  const path = step.path + ":" + start + (start === end ? "" : "-" + end);
  return "Step " + (i + 1) + " (" + path + ") in “" + walk.title + "” — " + why;
}
