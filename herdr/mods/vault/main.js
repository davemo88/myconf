// An Obsidian vault as a window: its notes in a list, one of them to read, with its
// links and pictures, or to edit. Obsidian can be open on the same files meanwhile:
// what changes there shows here, and edits are saved as you type.
import { View, div, image, svg } from "gpui-kit";
import { Editor, EditorState, Input, InputState, ScrollHandle, TextView, h_flex, v_flex } from "gpui-base";
import { appHome, checking, exec, nextCommand, notify, props, readTextFile, settings, theme, watchFolder, writeTextFile } from "herdr";
import { backlinks, folderOf, isNote, linked, noteOf, parts, resolve, search, titleOf, tree } from "./notes.js";
import { nameOf, show, showing, vaults } from "./vaults.js";

const LIST = 270, NARROW = 720, ROW = 28, MOST = 60;
const PAGE = 1360, WIDE = 1600, PICTURE = 1000, TEXT = 18; // widths at most: of text, of tables with pictures, of a picture; and the text's size
const SAVE_MS = 600, SETTLE_MS = 150;

export default class Vault extends View {
  init(_props, cx) {
    this.space = props()?.space;
    this.files = [];
    this.texts = new Map();
    this.sizes = new Map(); // of pictures, by path: [width, height]
    this.open = new Set();
    this.back = [];
    this.query = "";
    this.at = 0;
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.listScroll = ScrollHandle.new();
    this.input = InputState.new({ placeholder: "Search or create" });
    this.input.on("change", (_e, cx) => { this.query = this.input.value(); this.at = 0; cx.notify(); });
    this.input.on("submit", (_e, cx) => this.pick(this.at, cx));
    this.name = InputState.new({ placeholder: "Name of the new note" });
    this.name.on("submit", (_e, cx) => this.named(cx));
    if (checking()) return;
    this.handle.focus();
    cx.spawn(async cx => {
      const vault = showing(this.space)?.vault ?? props()?.vault;
      if (vault) await this.enter(vault, cx);
      else { this.choices = await vaults(); cx.notify(); }
    });
    cx.spawn(async cx => {
      for (;;) {
        const command = await nextCommand();
        if (command === "focus") this.focus();
        else if (command === "search") this.find();
        else if (command === "edit") this.editor ? this.done(cx) : this.edit(cx);
        else if (command === "back") this.leave(cx);
        cx.notify();
      }
    });
  }

  async close() { if (!checking()) await this.save(); }

  focus() { if (this.naming) this.name.focus(); else if (this.editor) this.editor.focus(); else this.handle.focus(); }
  find() { this.input.focus(); this.finding = true; }

  // A new note is named first, and goes beside the one shown unless the name has a folder.
  startNote() {
    this.missing = null;
    this.naming = true;
    this.name.set_value("");
    this.name.focus();
  }
  stopNaming() { this.naming = false; this.focus(); }
  beside(name) { return name.includes("/") || !folderOf(this.note ?? "") ? name : `${folderOf(this.note)}/${name}`; }
  named(cx) {
    const name = this.name.value().trim();
    if (!name) return;
    this.stopNaming();
    this.create(this.beside(name.replace(/^\/+/, "/")), cx);
    cx.notify();
  }

  // Esc: out of naming a note, of the search, or of editing.
  leave(cx) {
    if (this.naming) this.stopNaming();
    else if (this.finding || this.query) {
      this.finding = false;
      this.input.set_value("");
      this.query = "";
      this.focus();
    } else if (this.editor) this.done(cx);
  }

  async enter(vault, cx) {
    try {
      await this.save();
      this.stop();
      this.watch?.cancel();
      Object.assign(this, { vault, choices: null, note: null, files: [], texts: new Map(), back: [], open: new Set() });
      // Herdr only draws pictures from its own folder, so the vault is linked there.
      const { stdout } = await exec("/bin/sh", ["-c",
        'id=$(printf %s "$1" | cksum | cut -d" " -f1); mkdir -p "$2/vaults" && ln -sfn "$1" "$2/vaults/$id" && printf %s "$id"', "link", vault, appHome()]);
      this.pictures = `vaults/${stdout.trim()}`;
      await this.read();
      if (this.vault !== vault) return;
      const last = showing(this.space)?.vault === vault && showing(this.space).note;
      const first = [last, "Home.md", "README.md", `${nameOf(vault)}.md`].find(path => this.texts.has(path)) ?? [...this.texts.keys()].sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b))[0];
      if (first) await this.go(first, cx, { remember: false });
      else show(this.space, { vault, note: null });
    } catch (e) { this.failed = String(e?.message ?? e); }
    cx.notify();
    cx.spawn(cx => this.follow(vault, cx));
  }

  // Every file's path, and what the notes say.
  async read(only) {
    const vault = this.vault, { stdout, code, stderr } = await exec("/usr/bin/find", [vault, "-mindepth", "1", "-name", ".*", "-prune", "-o", "-type", "f", "-print"]);
    if (code !== 0) throw new Error(`Couldn't list the vault: ${stderr}`);
    const files = stdout.split("\n").filter(Boolean).map(path => path.slice(vault.length + 1));
    const notes = files.filter(isNote), again = notes.filter(path => !only || only.has(path) || !this.texts.has(path));
    const read = new Map(await Promise.all(again.map(async path => [path, await readTextFile(`${vault}/${path}`).catch(() => null) ?? ""])));
    if (this.vault !== vault) return;
    this.files = files;
    this.texts = new Map(notes.map(path => [path, read.has(path) && read.get(path) !== this.texts.get(path)?.text ? noteOf(read.get(path)) : this.texts.get(path) ?? noteOf("")]));
    this.from = null;
  }

  async follow(vault, cx) {
    while (this.vault === vault) {
      this.watch = watchFolder(vault);
      const changed = (await this.watch).filter(path => !path.slice(vault.length).includes("/."));
      if (this.vault !== vault) return;
      if (!changed.length) { await cx.sleep(SETTLE_MS); continue; }
      await cx.sleep(SETTLE_MS);
      const all = changed.some(path => path.length <= vault.length);
      try { await this.read(all ? undefined : new Set(changed.map(path => path.slice(vault.length + 1)))); }
      catch (e) { console.error(`vault: ${e?.message ?? e}`); continue; }
      this.compare();
      await this.measure();
      cx.notify();
    }
  }

  // The note being edited was changed by someone else: take that, unless you have unsaved edits.
  compare() {
    if (!this.editor || this.saving) return;
    const now = this.texts.get(this.note)?.text;
    if (now === undefined || now === this.base) return;
    if (this.editor.value() === this.base) { this.base = now; this.editor.set_value(now); }
    else if (this.editor.value() === now) this.base = now;
    else this.conflict = true;
  }

  async go(path, cx, { remember = true, heading = "" } = {}) {
    await this.save();
    if (this.conflict) return cx.notify(); // choose first
    this.stop();
    if (remember && this.note && this.note !== path) this.back.push(this.note);
    this.note = path;
    this.missing = null;
    this.failed = null;
    for (let folder = folderOf(path); folder; folder = folderOf(folder)) this.open.add(folder);
    show(this.space, { vault: this.vault, note: path });
    await this.measure();
    const at = heading ? this.parts().findIndex(part => part.heading?.toLowerCase() === heading.toLowerCase()) : 0;
    this.section = Math.max(0, at);
    cx.notify();
    // After it is laid out, from the far end, so that the heading comes to the top.
    cx.timer.after(30, cx => {
      this.scroll.scroll_to_item(at > 0 ? this.parts().length : 0);
      cx.notify();
      if (at > 0) cx.timer.after(30, cx => { this.scroll.scroll_to_item(at); cx.notify(); });
    });
  }

  goBack(cx) {
    const path = this.back.pop();
    if (path && this.texts.has(path)) this.go(path, cx, { remember: false });
  }

  parts() {
    const text = this.texts.get(this.note)?.text ?? "";
    if (this.cut?.text !== text) this.cut = { text, parts: parts(text) };
    return this.cut.parts;
  }

  // The size of each picture in the note, to leave room of the right shape.
  async measure() {
    const inside = this.parts().flatMap(part => part.rows ? part.rows.flat(2) : [part]).filter(part => part.picture);
    const paths = [...new Set(inside.map(part => resolve(this.files, part.picture, this.note)))].filter(path => path && !this.sizes.has(path));
    if (!paths.length) return;
    const vault = this.vault, { stdout } = await exec("/usr/bin/sips", ["-g", "pixelWidth", "-g", "pixelHeight", ...paths.map(path => `${vault}/${path}`)]);
    let path;
    const found = {};
    for (const line of stdout.split("\n")) {
      const [, name, value] = /^\s+(pixelWidth|pixelHeight): (\d+)/.exec(line) ?? [];
      if (name) (found[path] ??= {})[name] = Number(value);
      else if (line.startsWith(vault)) path = line.slice(vault.length + 1).trim();
    }
    for (const path of paths) this.sizes.set(path, [found[path]?.pixelWidth || 1600, found[path]?.pixelHeight || 900]);
  }

  edit(cx) {
    if (this.editor || !this.texts.has(this.note)) return;
    const t = theme();
    this.base = this.texts.get(this.note).text;
    this.editor = EditorState.new({ language: "markdown", value: this.base, soft_wrap: true, line_numbers: false, folding: false, font_size: TEXT,
      font_family: settings().font_family,
      syntax: { heading: t.ansi4, strong: t.foreground, code: t.ansi2, quote: t.muted, list: t.ansi3, link: t.ansi6 } });
    this.editor.on("change", (_e, cx) => {
      const turn = this.turn = (this.turn ?? 0) + 1;
      cx.timer.after(SAVE_MS, async cx => { if (turn === this.turn) { await this.save(); cx.notify(); } });
    });
    this.editor.focus();
    cx.notify();
  }

  async save(over = false) {
    if (!this.editor || (this.conflict && !over)) return;
    while (this.saving) await this.saving;
    const text = this.editor?.value(), note = this.note;
    if (text === undefined || text === this.base) return;
    this.saving = writeTextFile(`${this.vault}/${note}`, text, this.base).then(() => {
      this.base = text;
      this.texts.set(note, noteOf(text));
      this.failed = null;
    }, async e => {
      const now = await readTextFile(`${this.vault}/${note}`).catch(() => null);
      if (now !== null && now !== this.base) { this.texts.set(note, noteOf(now)); this.conflict = true; }
      else this.failed = `Couldn't save: ${e?.message ?? e}`;
    });
    await this.saving;
    this.saving = null;
  }

  async settle(mine, cx) {
    this.base = this.texts.get(this.note)?.text ?? "";
    this.conflict = false;
    if (mine) await this.save(true);
    else this.editor.set_value(this.base);
    cx.notify();
  }

  stop() { this.editor?.release(); this.editor = null; this.conflict = false; }

  async done(cx) {
    await this.save();
    if (!this.conflict && !this.failed) { this.stop(); await this.measure(); this.handle.focus(); }
    cx.notify();
  }

  async create(name, cx) {
    const path = `${name.replace(/\.md$/i, "").replace(/[\\:]/g, "-").split("/").filter(part => part && !/^\.+$/.test(part)).join("/")}.md`;
    if (path === ".md") return;
    try {
      if (folderOf(path)) await exec("/bin/mkdir", ["-p", `${this.vault}/${folderOf(path)}`]);
      if (!this.texts.has(path)) await writeTextFile(`${this.vault}/${path}`, "", null);
      await this.read(new Set([path]));
      await this.go(path, cx);
      this.edit(cx);
    } catch (e) { notify({ title: "Couldn't create the note", body: String(e?.message ?? e), level: "error" }); }
  }

  follows(url, cx) {
    const link = linked(url);
    if (link) return this.visit(link.path, link.heading, cx);
    if (/^(https?|mailto|obsidian):/i.test(url)) return void exec("/usr/bin/open", [url]);
    if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return;
    let path = url.split("#")[0];
    try { path = decodeURIComponent(path); } catch { /* as it is */ }
    const file = resolve(this.files, path, this.note);
    if (file && isNote(file)) return this.go(file, cx);
    // Something else on disk is shown, not started.
    exec("/usr/bin/open", ["-R", `${this.vault}/${file ?? `${folderOf(this.note)}/${path}`}`]);
  }

  visit(path, heading, cx) {
    const file = resolve(this.files, path, this.note);
    if (file && isNote(file)) return this.go(file, cx, { heading });
    if (file) return void exec("/usr/bin/open", ["-R", `${this.vault}/${file}`]);
    this.missing = path;
    cx.notify();
  }

  obsidian() { exec("/usr/bin/open", [`obsidian://open?path=${encodeURIComponent(this.note ? `${this.vault}/${this.note}` : this.vault)}`]); }

  // What the search has, and with no note of that name, making it.
  results() {
    const query = this.query.trim();
    if (this.found?.query === query && this.found.texts === this.texts && this.found.note === this.note) return this.found.results;
    const found = search(this.texts, query, MOST);
    if (found[0]?.rank !== 0) {
      found.push({ make: this.beside(query) });
    }
    this.found = { query, texts: this.texts, note: this.note, results: found };
    return found;
  }

  pick(index, cx) {
    if (!this.query.trim()) return;
    const result = this.results()[index];
    if (!result) return;
    this.input.set_value("");
    this.query = "";
    this.finding = false;
    this.handle.focus();
    if (result.make) this.create(result.make, cx);
    else this.go(result.path, cx);
  }

  key(e, cx) {
    const { platform, control, alt } = e.modifiers ?? {};
    if (platform || control || alt) return;
    if (this.naming) return;
    const step = { up: -1, down: 1 }[e.key];
    if (this.finding || this.query) {
      if (!step || !this.query.trim()) return;
      const count = this.results().length;
      this.at = (this.at + step + count) % count;
      this.listScroll.scroll_to_item(this.at);
    } else if (this.editor || !this.vault) return;
    else if (e.key === "e" || e.key === "enter") this.edit(cx);
    else if (e.key === "/" || e.key === "s") this.find();
    else if (e.key === "o") this.obsidian();
    else if (e.key === "n") this.startNote();
    else if (e.key === "backspace") this.goBack(cx);
    else if (step || e.key === "j" || e.key === "k") {
      const by = step ?? (e.key === "j" ? 1 : -1);
      this.section = Math.max(0, Math.min((this.section ?? 0) + by, this.parts().length));
      this.scroll.scroll_to_item(this.section);
    } else return;
    cx.stop_propagation();
    cx.notify();
  }

  // One line of the list; `on` is the note shown, or the result chosen.
  row(t, id, depth, on, act) {
    return h_flex().id(id).relative().w_full().min_h(ROW).flex_none().pl(8 + depth * 13).pr(8).gap(6).items_center().rounded(6).cursor_pointer()
      .bg(on ? t.selected : "#00000000").text_color(on ? t.foreground : t.muted).hover(s => s.bg(t.hover)).on_click((_e, cx) => { act(cx); cx.notify(); });
  }

  list(t) {
    if (this.query.trim()) {
      const at = Math.min(this.at, this.results().length - 1);
      return this.results().map((result, i) => result.make
        ? this.row(t, "make", 0, i === at, cx => this.pick(i, cx)).child(div().flex_none().child("+")).child(div().flex_1().min_w(0).truncate().child(`Create “${result.make}”`))
        : this.row(t, `found-${result.path}`, 0, i === at, cx => this.pick(i, cx)).child(v_flex().flex_1().min_w(0).py(4)
          .child(div().w_full().truncate().text_color(t.foreground).child(titleOf(result.path)))
          .child(div().w_full().truncate().text_size(12.5).text_color(t.dim).child(result.line ?? folderOf(result.path)))));
    }
    return tree([...this.texts.keys()], this.open).map(x => x.folder
      ? this.row(t, `folder-${x.folder}`, x.depth, false, () => { if (!this.open.delete(x.folder)) this.open.add(x.folder); })
        .child(div().w(10).flex_none().text_size(10).text_color(t.dim).child(x.open ? "▾" : "▸")).child(div().flex_1().min_w(0).truncate().font_medium().child(x.name))
      : this.row(t, `note-${x.path}`, x.depth, x.path === this.note, cx => this.go(x.path, cx))
        .child(div().w(10).flex_none()).child(div().flex_1().min_w(0).truncate().child(x.name)));
  }

  sidebar(t) {
    return v_flex().w(LIST).h_full().flex_none().min_h(0).p(10).gap(8).border_r_1().border_color(t.border).text_size(14)
      .child(h_flex().h(32).flex_none().px(9).gap(7).items_center().rounded(8).border_1().border_color(t.border).bg(t.background)
        .child(svg("mods/workspace-chrome/search.svg").size(14).flex_none().text_color(t.dim))
        .child(Input.new(this.input).flex_1().h_full().text_size(14).text_color(t.foreground)))
      .child(v_flex().id("notes").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.listScroll).children(this.list(t)))
      .child(h_flex().flex_none().justify_between().items_center().text_size(12).text_color(t.dim)
        .child(div().flex_1().min_w(0).truncate().child(`${nameOf(this.vault)} · ${this.texts.size} notes`))
        .child(this.button(t, "vaults", "Switch", async cx => { this.choices = await vaults(); cx.notify(); })));
  }

  button(t, id, name, act, strong = false) {
    return h_flex().id(id).relative().h(26).px(10).flex_none().items_center().rounded(7).border_1().border_color(t.border).cursor_pointer()
      .bg(strong ? t.selected : t.raised).text_size(12.5).text_color(t.foreground).hover(s => s.bg(t.hover)).on_click((_e, cx) => act(cx)).child(name);
  }

  // The most it can be is its own size, or the one the note asks for.
  picture(t, { picture, width }, room) {
    const path = resolve(this.files, picture, this.note);
    if (!path) return div().text_size(13).text_color(t.dim).child(`No picture “${picture}”`);
    const [w, h] = this.sizes.get(path) ?? [1600, 900], wide = Math.min(room, width || w, PICTURE);
    // A click shows it full size, in Preview.
    return div().id(`picture-${path}`).flex_none().on_click(() => exec("/usr/bin/open", ["-a", "Preview", `${this.vault}/${path}`]))
      .child(image(`${this.pictures}/${path}`).w(wide).h(wide * h / w).rounded(6));
  }

  text(id, text) {
    return TextView.markdown(id, text).selectable(true).on_link_click((url, cx) => this.follows(url, cx));
  }

  page(t, room) {
    const wide = Math.min(room - 48, WIDE), narrow = Math.min(wide, PAGE), id = `${this.vault}/${this.note}`;
    const draw = (part, i) => {
      if (part.picture) return this.picture(t, part, narrow);
      if (!part.rows) return div().w(narrow).child(this.text(`${id}-${i}`, part.text));
      const columns = Math.max(...part.rows.map(row => row.length)), w = (wide - 12 * (columns - 1)) / columns;
      return v_flex().w(wide).gap(16).children(part.rows.map((row, y) => h_flex().items_start().gap(12).children(row.map((cell, x) => v_flex().w(w).flex_none().gap(5).text_size(TEXT - 3).text_color(t.muted)
        .children(cell.map((piece, n) => piece.picture ? this.picture(t, piece, w) : div().w_full().child(this.text(`${id}-${i}-${y}-${x}-${n}`, piece.text))))))));
    };
    if (this.from?.note !== this.note) this.from = { note: this.note, notes: backlinks(this.texts, this.files, this.note) };
    const from = this.from.notes;
    return v_flex().id("page").flex_1().min_h(0).w_full().overflow_y_scrollbar().track_scroll(this.scroll).items_center().py(24).gap(14).text_size(TEXT).line_height(1.55).text_color(t.foreground)
      .children(this.parts().map((part, i) => h_flex().w(wide).flex_none().justify_center().child(draw(part, i))))
      .child(v_flex().w(narrow).flex_none().pt(18).pb(30).gap(8).children(from.length ? [
        div().w_full().border_t_1().border_color(t.border).pt(12).text_size(14).text_color(t.dim).child("Linked from"),
        h_flex().flex_wrap().gap(6).children(from.map(path => this.button(t, `from-${path}`, titleOf(path), cx => this.go(path, cx)))),
      ] : []));
  }

  notice(t, text, ...buttons) {
    return h_flex().flex_none().w_full().px(16).py(8).gap(10).items_center().bg(t.raised).border_b_1().border_color(t.border).text_size(13)
      .child(div().flex_1().min_w(0).text_color(t.foreground).child(text)).children(buttons);
  }

  namer(t) {
    return h_flex().flex_none().w_full().px(16).py(8).gap(10).items_center().bg(t.raised).border_b_1().border_color(t.border).text_size(13)
      .child(div().flex_none().text_color(t.muted).child(`${folderOf(this.note ?? "") || nameOf(this.vault)} /`))
      .child(h_flex().flex_1().min_w(0).h(28).px(9).items_center().rounded(7).border_1().border_color(t.border).bg(t.background)
        .child(Input.new(this.name).flex_1().h_full().text_size(13).text_color(t.foreground)))
      .child(this.button(t, "cancel", "Cancel", cx => { this.stopNaming(); cx.notify(); }))
      .child(this.button(t, "make-note", "Create", cx => this.named(cx), true));
  }

  header(t, narrow) {
    return h_flex().h(46).flex_none().w_full().px(14).gap(8).items_center().border_b_1().border_color(t.border)
      .children(this.back.length ? [this.button(t, "back", "←", cx => this.goBack(cx))] : [])
      .children(narrow ? [this.button(t, "search", "Notes", cx => { this.find(); cx.notify(); })] : [])
      .child(h_flex().flex_1().min_w(0).gap(8).items_center()
        .child(div().flex_initial().min_w(0).truncate().text_size(15).font_semibold().text_color(t.foreground).child(this.note ? titleOf(this.note) : nameOf(this.vault)))
        .child(div().flex_initial().min_w(0).truncate().text_size(12).text_color(t.dim).child(folderOf(this.note ?? ""))))
      .child(this.button(t, "new", "New note", cx => { this.startNote(); cx.notify(); }))
      .child(this.button(t, "obsidian", "Obsidian", () => this.obsidian()))
      .children(this.note ? [this.button(t, "edit", this.editor ? "Done" : "Edit", cx => this.editor ? this.done(cx) : this.edit(cx), true)] : []);
  }

  // Which vault, when the space has none or you want another.
  chooser(t) {
    return v_flex().size_full().items_center().justify_center().gap(10)
      .child(div().text_size(15).font_semibold().text_color(t.foreground).child(this.choices.length ? "Open a vault" : "Obsidian has no vaults on this computer"))
      .children(this.choices.map(path => v_flex().id(`vault-${path}`).relative().w(420).px(14).py(10).gap(2).rounded(10).border_1().border_color(path === this.vault ? t.muted : t.border).bg(t.raised).cursor_pointer()
        .hover(s => s.bg(t.hover)).on_click((_e, cx) => this.enter(path, cx))
        .child(div().text_size(14).font_semibold().text_color(t.foreground).child(nameOf(path)))
        .child(div().w_full().truncate().text_size(12).text_color(t.dim).child(path))));
  }

  draw() {
    const t = theme(), width = this.width ?? 1200, narrow = width < NARROW, listed = !narrow || this.finding || Boolean(this.query);
    const root = h_flex().id("vault").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .on_size_change((size, cx) => { this.width = size.width / (settings().zoom ?? 1); cx.notify(); })
      .size_full().min_h(0).items_start().bg(t.background).text_color(t.foreground);
    if (this.choices) return root.child(this.chooser(t));
    if (!this.vault) return root;
    return root.children(listed ? [this.sidebar(t)] : [])
      .child(v_flex().flex_1().min_w(0).h_full().min_h(0).child(this.header(t, narrow))
        .children(this.failed ? [this.notice(t, this.failed)] : [])
        .children(this.conflict ? [this.notice(t, "This note was also changed somewhere else.",
          this.button(t, "theirs", "Use that version", cx => this.settle(false, cx)), this.button(t, "mine", "Keep mine", cx => this.settle(true, cx)))] : [])
        .children(this.naming ? [this.namer(t)] : [])
        .children(this.missing ? [this.notice(t, `There is no note “${this.missing}” yet.`,
          this.button(t, "dismiss", "Close", cx => { this.missing = null; cx.notify(); }),
          this.button(t, "create", "Create it", cx => { const name = this.missing; this.missing = null; this.create(this.beside(name), cx); }, true))] : [])
        .children(this.editor ? [h_flex().flex_1().min_h(0).w_full().justify_center().child(div().h_full().w(Math.min(width - (listed ? LIST : 0) - 48, PAGE)).py(14).child(Editor.new(this.editor).size_full()))]
          : this.note ? [this.page(t, width - (listed ? LIST : 0))] : []));
  }

  // Hint mode finds what can be clicked here by looking on.
  render(cx) {
    const draw = () => this.draw();
    return globalThis[Symbol.for("hints.within")]?.(this, cx, draw) ?? draw();
  }
}
