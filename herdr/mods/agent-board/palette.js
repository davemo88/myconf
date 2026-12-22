// The colors of the background for a space: its logo's main ones, or shades around a
// single color.

const LEVEL = 205; // the brightest channel of every color, so that no logo glares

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

export function palette(hues) {
  if (hues.length > 2) return hues.map(([h, s]) => fromHsv(h, s, LEVEL));
  // Too few to flow: add darker and slightly shifted ones around them.
  return hues.flatMap(([h, s]) => [fromHsv(h, s, LEVEL), fromHsv((h + 338) % 360, s, LEVEL * 0.6), fromHsv(h, s, LEVEL * 0.85), fromHsv((h + 22) % 360, s, LEVEL * 0.7)]);
}

export const hueOf = color => toHsv([1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16))).slice(0, 2);
