// Obsidian's Markdown, as far as reading it goes: links between notes, embedded
// pictures, and a note cut into parts that can be drawn and scrolled to one by one.
// Nothing here talks to Herdr.

const PICTURE = /\.(png|jpe?g|gif|webp|svg|bmp)$/i;
const CODE = /(```[\s\S]*?(?:```|$)|`[^`\n]+`)/;
const EMBED = /!\[\[([^\]]+?)\]\]|!\[([^\]]*)\]\((?!https?:)<?([^)>]+)>?\)/g;
export const SCHEME = "vault://note/";

export const isPicture = path => PICTURE.test(path);
export const isNote = path => /\.md$/i.test(path);
export const titleOf = path => path.split("/").pop().replace(/\.md$/i, "");
export const folderOf = path => path.split("/").slice(0, -1).join("/");
const same = text => text.normalize("NFC").toLowerCase();

// `Note#Heading|shown`, where a table has `\|` for the bar.
function target(inner) {
  const [to, ...shown] = inner.replace(/\\\|/g, "|").split("|"), [path, ...heading] = to.split("#");
  return { path: path.trim(), heading: heading.pop()?.trim() ?? "", shown: shown.join("|").trim() };
}

// What to look files up by, made once for a list of them: a draw has little time.
const indexes = new WeakMap();
function indexOf(files) {
  if (!indexes.has(files)) {
    const exact = new Map(), named = new Map();
    for (const file of files) {
      const name = same(file), last = name.split("/").pop();
      exact.set(name, file);
      named.set(last, [...named.get(last) ?? [], [name, file]]);
    }
    indexes.set(files, { exact, named });
  }
  return indexes.get(files);
}

// The file a link means: from the vault's root, beside the note, or else anywhere, the
// shortest path first.
export function resolve(files, path, from = "") {
  if (!path) return from;
  const { exact, named } = indexOf(files), joined = [];
  for (const part of `${folderOf(from)}/${path}`.split("/")) {
    if (part === "..") joined.pop();
    else if (part && part !== ".") joined.push(part);
  }
  const plain = same(path.replace(/^\/|^(\.\/)+/g, "")), beside = same(joined.join("/"));
  for (const want of [plain, `${plain}.md`, beside, `${beside}.md`]) if (exact.has(want)) return exact.get(want);
  return [plain, `${plain}.md`].flatMap(want => (named.get(want.split("/").pop()) ?? []).filter(([name]) => name.endsWith(`/${want}`)))
    .map(([, file]) => file).sort((a, b) => a.length - b.length)[0];
}

const outsideCode = (text, change) => text.split(CODE).map((part, i) => i % 2 ? part : change(part)).join("");
const bare = text => text.replace(/[[\]]/g, "\\$&");

// `[[links]]` as Markdown ones, with an address of ours; `==marks==` and callouts as bold.
export const readable = text => outsideCode(text, part => part
  .replace(/!?\[\[([^\]]+?)\]\]/g, (_all, inner) => {
    const { path, heading, shown } = target(inner), name = shown || [titleOf(path), heading].filter(Boolean).join(" › ");
    return `[${bare(name)}](${SCHEME}${encodeURIComponent(path).replace(/[()']/g, c => `%${c.charCodeAt(0).toString(16)}`)}${heading ? `?${encodeURIComponent(heading).replace(/[()']/g, c => `%${c.charCodeAt(0).toString(16)}`)}` : ""})`;
  })
  .replace(/==([^=\n]+)==/g, "**$1**")
  .replace(/^(\s*>\s*)\[!(\w+)\][+-]?[ \t]*(.*)$/gm, (_all, quote, kind, title) => `${quote}**${title || kind[0].toUpperCase() + kind.slice(1)}**\n${quote}`));

// Our addresses back into what they link to; null for others.
export function linked(url) {
  if (!url.startsWith(SCHEME)) return null;
  const [path, heading = ""] = url.slice(SCHEME.length).split("?");
  return { path: decodeURIComponent(path), heading: decodeURIComponent(heading) };
}

// Text and pictures in turn: [{ text } | { picture, width }].
function pieces(text) {
  const out = [];
  let from = 0;
  const say = part => { if (part.trim()) out.push({ text: readable(part.replace(/^\s*\n|\s+$/g, "")) }); };
  for (const m of text.matchAll(EMBED)) {
    const { path, shown } = m[1] ? target(m[1]) : { path: decode(m[3]), shown: "" };
    if (!isPicture(path)) continue;
    say(text.slice(from, m.index));
    out.push({ picture: path, width: parseInt(shown) || 0 });
    from = m.index + m[0].length;
  }
  say(text.slice(from));
  return out;
}
function decode(path) { try { return decodeURIComponent(path); } catch { return path; } }

const cells = line => line.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map(cell => pieces(cell.trim().replace(/<br\s*\/?>/gi, "\n\n")));
const hasPicture = text => [...text.matchAll(EMBED)].some(m => isPicture(m[1] ? target(m[1]).path : m[3]));

// The parts of a note: { heading, text }, { picture, width }, or { rows } for a table
// with pictures. A heading starts a part.
export function parts(source) {
  const front = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/.exec(source)?.[0] ?? "";
  const out = [];
  let held = [], fence = null, table = [];
  const flush = () => {
    const text = held.join("\n"), heading = /^#{1,6}\s+(.*?)\s*#*$/.exec(held[0] ?? "")?.[1];
    held = [];
    if (!text.trim()) return;
    if (/```/.test(text) && !hasPicture(outsideCode(text, x => x).split(CODE).filter((_x, i) => i % 2 === 0).join(""))) out.push({ text: readable(text) });
    else out.push(...pieces(text));
    if (heading) { const first = out.findLast(part => part.text?.startsWith("#")); if (first) first.heading = heading; }
  };
  const endTable = () => {
    if (!table.length) return;
    const lines = table;
    table = [];
    if (!lines.some(hasPicture)) return void held.push(...lines);
    flush();
    const rows = lines.filter(line => !/^[\s|:-]+$/.test(line)).map(cells).filter(row => row.some(cell => cell.length));
    out.push({ rows });
  };
  for (const line of source.slice(front.length).split(/\r?\n/)) {
    const mark = /^\s*(```+|~~~+)/.exec(line)?.[1];
    if (mark && !fence) { endTable(); fence = mark; }
    else if (mark && mark[0] === fence?.[0] && mark.length >= fence.length) fence = null;
    else if (!fence && /^\s*\|/.test(line)) { table.push(line); continue; }
    else if (!fence) { endTable(); if (/^#{1,6}\s/.test(line)) flush(); }
    held.push(line);
  }
  endTable();
  flush();
  return out;
}

// A note as it is kept: what it says, that for searching, and what it links to.
export const noteOf = text => ({ text, plain: same(text), links: [...text.matchAll(/\[\[([^\]]+?)\]\]/g)].map(m => target(m[1]).path) });

// Which notes link to `path`.
export const backlinks = (notes, files, path) =>
  [...notes].filter(([from, { links }]) => from !== path && links.some(link => resolve(files, link, from) === path)).map(([from]) => from).sort();

// By name first, then by what is written in them, with the line it is on.
export function search(notes, query, most) {
  const words = same(query).split(/\s+/).filter(Boolean), all = [];
  for (const [path, { text, plain }] of notes) {
    const name = same(titleOf(path)), whole = same(path);
    if (words.every(word => whole.includes(word))) {
      all.push({ path, rank: name === same(query) ? 0 : name.startsWith(words[0]) ? 1 : words.every(word => name.includes(word)) ? 2 : 3 });
      continue;
    }
    if (!words.every(word => plain.includes(word))) continue;
    const found = plain.indexOf(words[0]), start = plain.lastIndexOf("\n", found) + 1, at = found - start;
    const line = text.slice(start, start + 2000).split("\n")[0]; // folding the case keeps lengths, but for a few letters
    all.push({ path, rank: 4, line: (at > 30 ? "…" : "") + line.slice(Math.max(0, at - 30), at + 90).trim() });
  }
  return all.sort((a, b) => a.rank - b.rank || a.path.localeCompare(b.path)).slice(0, most);
}

// The list beside the note: folders before notes, and only what is in open folders.
export function tree(files, open) {
  const out = [];
  const walk = (folder, depth) => {
    const prefix = folder ? `${folder}/` : "", inside = files.filter(file => file.startsWith(prefix));
    const folders = new Set(inside.map(file => file.slice(prefix.length).split("/")).filter(p => p.length > 1).map(p => p[0]));
    for (const name of [...folders].sort((a, b) => a.localeCompare(b))) {
      const path = prefix + name;
      out.push({ folder: path, name, depth, open: open.has(path) });
      if (open.has(path)) walk(path, depth + 1);
    }
    for (const file of inside.filter(file => !file.slice(prefix.length).includes("/")).sort((a, b) => a.localeCompare(b))) out.push({ path: file, name: titleOf(file), depth });
  };
  walk("", 0);
  return out;
}
