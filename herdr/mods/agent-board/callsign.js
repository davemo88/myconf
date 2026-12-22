// Each agent's silly callsign, kept as a `callsign` label on its terminal, so it
// lasts as long as the terminal does and the `crew` command can look it up.
import { terminals } from "herdr";

const NAMES = `waffles noodle pickles biscuit turnip nugget wombat bongo gizmo pudding
  tater sprocket dumpling yeti kazoo muffin goblin burrito moose pretzel
  walrus crumpet doodle beans rascal gherkin banjo meatball narwhal pancake
  ziggy tofu badger cupcake disco radish bagel mango otter fudge
  snorkel taco pigeon marmalade boomer cabbage llama wizard peanut jellybean
  possum ravioli turbo custard gopher sardine bubbles kebab ferret nacho
  toast mullet panda crouton hobbit relish platypus donut wiggles spatula
  lobster chutney yodel truffle hamster gravy pogo strudel puffin chowder`.split(/\s+/);

export const callsigns = () => new Map(terminals().filter(x => x.labels?.callsign).map(x => [x.address, x.labels.callsign]));

export const pretty = name => name ? name[0].toUpperCase() + name.slice(1) : "";

export const hash = text => [...text].reduce((h, c) => (h * 31 + c.codePointAt(0)) >>> 0, 7);

// A callsign nobody in `taken` has, with its own first two letters if any are
// left (they are its hint); numbered once all the names are out.
export function pick(address, taken) {
  const start = hash(address) % NAMES.length;
  const names = [...NAMES.slice(start), ...NAMES.slice(0, start)];
  const starts = new Set([...taken].map(name => name.slice(0, 2)));
  const free = names.find(name => !starts.has(name.slice(0, 2))) ?? names.find(name => !taken.has(name));
  if (free) return free;
  for (let n = 2; ; n++) {
    const name = names.find(name => !taken.has(name + n));
    if (name) return name + n;
  }
}

// What to type for each callsign: its first two letters, or as many as tell it
// from the others. A name that begins another one gets none.
export function initials(names) {
  const out = new Map();
  for (const name of names) {
    for (let n = 2; n <= name.length; n++) {
      if (names.some(other => other !== name && other.startsWith(name.slice(0, n)))) continue;
      out.set(name, name.slice(0, n));
      break;
    }
  }
  return out;
}
