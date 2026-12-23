// The hues of a space's logo or paint, and the background's colors for them.

const LEVEL = 205; // the brightest channel of every color, so that none glares

function toHsv([r, g, b]) {
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, max ? d / max : 0, max / 255];
}

function fromHsv(h, s, level) {
  const channel = n => { const k = (n + h / 60) % 6; return level * (1 - s * Math.max(0, Math.min(k, 4 - k, 1))); };
  return "#" + [5, 3, 1].map(n => Math.round(channel(n)).toString(16).padStart(2, "0")).join("");
}

const apart = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));

// The hues that stand out in a picture, as [hue, saturation]. `pixels` is hex, bbggrraa each.
export function mainHues(pixels) {
  const bins = Array.from({ length: 24 }, () => ({ weight: 0, r: 0, g: 0, b: 0 }));
  for (let i = 0; i + 8 <= pixels.length; i += 8) {
    const [b, g, r, a] = [0, 2, 4, 6].map(o => parseInt(pixels.slice(i + o, i + o + 2), 16));
    const [h, s, v] = toHsv([r, g, b]), weight = s * s * v * a / 255;
    if (s < 0.25 || v < 0.2) continue;
    const bin = bins[Math.floor(h / 15) % 24];
    bin.weight += weight; bin.r += r * weight; bin.g += g * weight; bin.b += b * weight;
  }
  const most = Math.max(...bins.map(bin => bin.weight));
  const hues = [];
  for (const bin of bins.filter(bin => bin.weight > most * 0.12).sort((a, b) => b.weight - a.weight)) {
    const [h, s] = toHsv([bin.r, bin.g, bin.b].map(c => c / bin.weight));
    if (hues.length < 5 && hues.every(([other]) => apart(h, other) > 24)) hues.push([Math.round(h), Math.round(s * 100) / 100]);
  }
  return hues.sort((a, b) => a[0] - b[0]);
}

// Street lamps at night: pools of amber light, with embers between them. The space's
// main hue only leans them, from orange for blue ones to gold for yellow ones.
const LAMP = 30, LEAN = 5;

export function palette([[hue]]) {
  const h = LAMP + LEAN * Math.cos((hue - 60) * Math.PI / 180);
  return [fromHsv(h, 0.82, LEVEL), fromHsv(h - 4, 0.86, LEVEL * 0.55), fromHsv(h + 3, 0.7, LEVEL * 0.95), fromHsv(h - 3, 0.84, LEVEL * 0.7)];
}

export const hueOf = color => toHsv([1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16))).slice(0, 2);
