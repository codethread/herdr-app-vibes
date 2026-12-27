// A paired row is one logical line on either side. The two panes always
// advance by the larger of their wrapped heights, including missing lines.
export function parsePatch(patch) {
  const rows = [], hunks = [], changes = [];
  let left = 0, right = 0, pending = [], added = [], last, add = 0, del = 0;
  function flush() {
    if ((pending.length || added.length) && changes.length < hunks.length) changes.push(rows.length);
    for (let i = 0; i < Math.max(pending.length, added.length); i++) {
      const a = pending[i], b = added[i];
      if (a && b) {
        // Stronger background on the characters that changed within a pair.
        let prefix = 0, end = 0;
        const n = Math.min(a.text.length, b.text.length);
        while (prefix < n && a.text[prefix] === b.text[prefix]) prefix++;
        while (end < n - prefix && a.text[a.text.length - end - 1] === b.text[b.text.length - end - 1]) end++;
        if (/[\udc00-\udfff]/.test(a.text[prefix])) prefix--;
        if (end && /[\udc00-\udfff]/.test(a.text[a.text.length - end])) end--;
        a.range = [prefix, a.text.length - end]; b.range = [prefix, b.text.length - end];
      }
      rows.push({ a, b });
    }
    pending = []; added = [];
  }
  for (const line of patch.split("\n")) {
    const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (match) {
      flush();
      left = +match[1]; right = +match[2];
      hunks.push(rows.length);
      rows.push({ header: hunks.length, left, right });
      continue;
    }
    if (!hunks.length) continue;
    if (line[0] === "\\") { if (last) last.eof = true; continue; }
    let text = line.slice(1).replace(/\r$/, "");
    if (text.includes("\t")) {
      let column = 0;
      text = text.split("\t").map((part, i) => {
        const spaces = i ? 4 - column % 4 : 0;
        column += spaces + part.length;
        return " ".repeat(spaces) + part;
      }).join("");
    }
    if (line[0] === "-") {
      pending.push(last = { number: left++, text, mark: "−" }); del++;
    } else if (line[0] === "+") {
      added.push(last = { number: right++, text, mark: "+" }); add++;
    } else if (line[0] === " ") {
      flush();
      const a = { number: left++, text }, b = { number: right++, text };
      rows.push({ a, b }); last = b;
    }
  }
  flush();
  return { rows, hunks, changes, add, del, digits: String(Math.max(left, right)).length };
}

// Menlo is fixed pitch. Count Unicode scalars rather than UTF-16 units.
// Keep combining marks, variation selectors and emoji joins with their base.
const wide = /[\p{Ideographic}\p{Emoji_Presentation}\p{Extended_Pictographic}\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\ufe10-\ufe19\ufe30-\ufe6f\uff01-\uff60\uffe0-\uffe6]/u;
const mark = /[\p{M}\u200d\u{1f3fb}-\u{1f3ff}]/u;

export function wrap(text, columns) {
  const parts = [];
  let start = 0, offset = 0, cells = 0, join = false, boundary = 0, width = 0;
  for (const ch of text) {
    const size = join || mark.test(ch) ? 0 : wide.test(ch) ? 2 : 1;
    if (size && cells && cells + size > columns) {
      // Prefer a word boundary, but still wrap long tokens and URLs.
      const soft = boundary > start && width >= columns / 2;
      const stop = soft ? boundary : offset;
      parts.push(text.slice(start, stop)); start = stop;
      cells = soft ? cells - width : 0;
    }
    cells += size; offset += ch.length; join = ch === "\u200d";
    if (/[\s/.,;)-]/.test(ch)) { boundary = offset; width = cells; }
  }
  parts.push(text.slice(start));
  return parts;
}

const keywords = new Set(("as async await break case catch class const continue def default defer do else enum export extends false finally fn for from func function if impl import in instanceof interface let match mod move new nil None null of package private pub public raise return self static struct super switch this throw trait true try type typeof undefined use var void while with yield and or not mut local end then echo select where insert update delete into order by join").split(" "));
const types = new Set("string number boolean bool int float double char str any unknown never".split(" "));
const tokens = /\/\/.*|\/\*.*?(?:\*\/|$)|#.*|--.*|"(?:\\.|[^"\\])*"?|'(?:\\.|[^'\\])*'?|`(?:\\.|[^`\\])*`?|[a-zA-Z_$][\w$]*|\b(?:0x[\da-fA-F]+|\d+(?:\.\d+)?)\b|\s+|./gu;

function syntax(text, ext) {
  if (/^(md|mdx|txt|rst)$/.test(ext))
    return [[text, /^#+\s/.test(text) ? "keyword" : "plain"]];
  const hash = /^(py|rb|sh|bash|zsh|nu|yaml|yml|toml|ini|pl|r|conf|ex|exs)$/.test(ext);
  const dash = /^(sql|lua|luau|hs)$/.test(ext);
  const out = [];
  for (const m of text.matchAll(tokens)) {
    const word = m[0], rest = text[m.index + word.length];
    let kind = "plain";
    if ((word.startsWith("#") && hash) || (word.startsWith("--") && dash) ||
        ((word.startsWith("//") || word.startsWith("/*")) && !hash && !dash)) kind = "comment";
    else if (/^["'`]/.test(word)) kind = rest === ":" ? "property" : "string";
    else if (/^\d/.test(word)) kind = "number";
    else if (keywords.has(ext === "sql" ? word.toLowerCase() : word)) kind = "keyword";
    else if (types.has(word) || /^[A-Z]/.test(word)) kind = "type";
    else if (rest === "(") kind = "call";
    else if (rest === ":") kind = "property";
    out.push([word, kind]);
  }
  return out;
}

// Split token runs at wrap and intraline boundaries without losing whitespace.
function segments(line, columns, ext) {
  if (!line) return [];
  const text = line.text + (line.eof ? "  ⏎ No final newline" : "");
  const pieces = wrap(text, columns);
  const spans = syntax(text, ext);
  let at = 0, token = 0, tokenEnd = spans[0]?.[0].length ?? 0;
  const [start, end] = line.range || [-1, -1];
  return pieces.map((piece, i) => {
    const runs = [], limit = at + piece.length;
    while (at < limit) {
      const next = Math.min(limit, tokenEnd, at < start ? start : at < end ? end : limit);
      const strong = at >= start && at < end;
      const kind = spans[token][1], part = text.slice(at, next);
      const prev = runs[runs.length - 1];
      if (prev && prev.kind === kind && prev.strong === strong) prev.text += part;
      else runs.push({ kind, text: part, strong });
      at = next;
      if (at === tokenEnd) tokenEnd += spans[++token]?.[0].length ?? 0;
    }
    return { mark: line.mark, number: i ? null : line.number, runs };
  });
}

export function reflow(patch, file, columns) {
  const rows = [], starts = [];
  const ext = file.split(".").pop().toLowerCase();
  patch.rows.forEach((row, index) => {
    starts.push(rows.length);
    if (row.header) { rows.push({ ...row, index }); return; }
    const left = segments(row.a, columns, ext);
    const right = segments(row.b, columns, ext);
    for (let i = 0; i < Math.max(left.length, right.length); i++)
      rows.push({ a: left[i], b: right[i], index });
  });
  return { rows, starts };
}

export function nearestRow(rows, line, side) {
  let best = 0, distance = Infinity;
  rows.forEach(({ a, b }, i) => {
    if (!a && !b) return;
    const preferred = side === "before" ? a : b;
    const d = Math.abs((preferred || b || a).number - line) + (preferred ? 0 : 0.5);
    if (d < distance) { distance = d; best = i; }
  });
  return best;
}
