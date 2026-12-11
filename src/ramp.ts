/**
 * A sequential colour scale for the heat map, made from the theme: one hue
 * (the theme's amber for time waiting for you, its green for time working),
 * in steps of evenly rising contrast with the card, in OKLCH so the steps
 * look even. On a dark theme the steps go from near the card up to the
 * bright colour; on a light one from a pale tint down to a deep one: more
 * is always further from the card, so it reads without the hue (colour
 * blindness, a grey panel).
 */

type Rgb = [number, number, number];

const hex = (c: string): Rgb | undefined => {
  const m = /^#([0-9a-f]{6})$/i.exec(c.trim());
  if (!m) return undefined;
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const toHex = ([r, g, b]: Rgb) => `#${[r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`.toUpperCase();

const lin = (v: number) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const gam = (v: number) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

/** sRGB → OKLCH: [L 0–1, C, h radians]. */
export function oklch(c: string): [number, number, number] | undefined {
  const rgb = hex(c);
  if (!rgb) return undefined;
  const [r, g, b] = rgb.map(lin) as Rgb;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, B), Math.atan2(B, A)];
}

function fromOklch(L: number, C: number, h: number): Rgb | undefined {
  const A = C * Math.cos(h), B = C * Math.sin(h);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const rgb: Rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  if (rgb.some((v) => v < -0.0005 || v > 1.0005)) return undefined;
  return rgb.map(gam) as Rgb;
}

/** In the sRGB gamut: the chroma lowered until it fits, the lightness and hue kept. */
function inGamut(L: number, C: number, h: number): string {
  for (let c = C; c >= 0; c -= 0.004) {
    const rgb = fromOklch(L, c, h);
    if (rgb) return toHex(rgb);
  }
  return toHex(fromOklch(L, 0, h) ?? [L * 255, L * 255, L * 255]);
}

/**
 * `n` steps of `color` against the card `surface`, the first just off the
 * card, the last the strongest. Colours that aren't `#RRGGBB` give `n`
 * times `color` (the caller draws sizes instead).
 */
export function ramp(color: string, surface: string, n = 5): string[] {
  const top = oklch(color), card = oklch(surface);
  if (!top || !card) return Array.from({ length: n }, () => color);
  const dark = card[0] < 0.5;
  // Dark card: from a little above it up to the colour itself. Light card: from a pale tint down to a deeper shade than the colour.
  const L0 = dark ? Math.min(card[0] + 0.14, top[0] - 0.3) : Math.max(0.9, card[0] - 0.07);
  const L1 = dark ? Math.max(top[0], L0 + 0.3) : Math.min(top[0] - 0.08, 0.6);
  const C0 = Math.min(top[1], 0.045), C1 = top[1];
  return Array.from({ length: n }, (_, i) => {
    const k = n === 1 ? 1 : i / (n - 1);
    return inGamut(L0 + (L1 - L0) * k, C0 + (C1 - C0) * Math.sqrt(k), top[2]);
  });
}

/** Lightness 0–1 (OKLCH) of a `#RRGGBB` colour. */
export const lightness = (c: string) => oklch(c)?.[0] ?? 0;

/** `a` and `b` mixed, `k` of the way from `a` to `b`. */
function mix(a: string, b: string, k: number): string {
  const x = hex(a), y = hex(b);
  if (!x || !y) return a;
  return toHex([0, 1, 2].map((i) => x[i]! + (y[i]! - x[i]!) * k) as Rgb);
}

/**
 * The colour of zero: the card's edge colour, a neutral just off the card,
 * unless that is further from the card than the scale's first step (light
 * themes): then halfway to the edge or less, so zero never looks like more.
 */
export function zeroStep(surface: string, edge: string, first: string): string {
  const card = lightness(surface);
  const reach = Math.abs(lightness(first) - card);
  for (const k of [1, 0.6, 0.4, 0.25]) {
    const z = mix(surface, edge, k);
    if (Math.abs(lightness(z) - card) <= reach * 0.6) return z;
  }
  return mix(surface, edge, 0.15);
}
