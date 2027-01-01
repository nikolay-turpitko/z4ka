// Precomputes the Material 3 colour palette into static/palette.css: Beer CSS's
// colour variables for the light and the dark theme, on Beer's own selectors.
// The page links palette.css after beer.min.css, so these values replace Beer's
// default purple. Beer's runtime theme JS is not used: the palette is computed
// once here and committed.
//
// Run: go-task palette (needs network on the first run to fetch the library).
// The library is pinned exactly and its integrity is held by scripts/palette.lock.
// 0.4.0 is not usable: its ESM build imports files without the ".js" extension.
//
// material-color-utilities: Copyright 2021 Google LLC, Apache License 2.0.

import {
  argbFromHex,
  MaterialDynamicColors as C,
  type DynamicColor,
  Hct,
  hexFromArgb,
  SchemeFidelity,
  SchemeTonalSpot,
} from "npm:@material/material-color-utilities@0.3.0";

// The colours the master picks from in the settings,
// each in the light and the dark theme. The first is the default, on Beer's
// own selectors: the Material 3 baseline purple, tonal spot (the Material 3
// default), the look the trainer approved on the prototype. The others are the
// bright ones the user asked for: fidelity keeps the seed's own chroma, so the
// primary is the seed itself or a tone of it. A colour is chosen by the class
// "color-<name>" on <html> (src/shell; static/app.css has the status colours,
// which do not change with it).
type Seed = { readonly name: string; readonly seed: string; readonly variant: "tonal" | "fidelity" };
const SEEDS: readonly Seed[] = [
  { name: "purple", seed: "#6750A4", variant: "tonal" },
  { name: "green", seed: "#1B873F", variant: "fidelity" },
  { name: "orange", seed: "#E8650A", variant: "fidelity" },
];

// Contrast level 0: standard.
const CONTRAST_LEVEL = 0;

// WCAG 2 AA for normal text. Every on-X colour must reach it against X.
const MIN_CONTRAST = 4.5;

const OUT = new URL("../static/palette.css", import.meta.url);

// Every colour variable Beer CSS 5.0.3 defines on ":root, body.light" and
// "body.dark", in Beer's order. A variable missing here falls back to Beer.
const ROLES: ReadonlyArray<readonly [string, DynamicColor]> = [
  ["primary", C.primary],
  ["on-primary", C.onPrimary],
  ["primary-container", C.primaryContainer],
  ["on-primary-container", C.onPrimaryContainer],
  ["secondary", C.secondary],
  ["on-secondary", C.onSecondary],
  ["secondary-container", C.secondaryContainer],
  ["on-secondary-container", C.onSecondaryContainer],
  ["tertiary", C.tertiary],
  ["on-tertiary", C.onTertiary],
  ["tertiary-container", C.tertiaryContainer],
  ["on-tertiary-container", C.onTertiaryContainer],
  ["error", C.error],
  ["on-error", C.onError],
  ["error-container", C.errorContainer],
  ["on-error-container", C.onErrorContainer],
  ["background", C.background],
  ["on-background", C.onBackground],
  ["surface", C.surface],
  ["on-surface", C.onSurface],
  ["surface-variant", C.surfaceVariant],
  ["on-surface-variant", C.onSurfaceVariant],
  ["outline", C.outline],
  ["outline-variant", C.outlineVariant],
  ["shadow", C.shadow],
  ["scrim", C.scrim],
  ["inverse-surface", C.inverseSurface],
  ["inverse-on-surface", C.inverseOnSurface],
  ["inverse-primary", C.inversePrimary],
  ["surface-dim", C.surfaceDim],
  ["surface-bright", C.surfaceBright],
  ["surface-container-lowest", C.surfaceContainerLowest],
  ["surface-container-low", C.surfaceContainerLow],
  ["surface-container", C.surfaceContainer],
  ["surface-container-high", C.surfaceContainerHigh],
  ["surface-container-highest", C.surfaceContainerHighest],
];

// Text-on-background pairs whose contrast is checked: [text, background].
const PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["on-primary", "primary"],
  ["on-primary-container", "primary-container"],
  ["on-secondary", "secondary"],
  ["on-secondary-container", "secondary-container"],
  ["on-tertiary", "tertiary"],
  ["on-tertiary-container", "tertiary-container"],
  ["on-error", "error"],
  ["on-error-container", "error-container"],
  ["on-background", "background"],
  ["on-surface", "surface"],
  ["on-surface", "surface-dim"],
  ["on-surface", "surface-bright"],
  ["on-surface", "surface-container-lowest"],
  ["on-surface", "surface-container-low"],
  ["on-surface", "surface-container"],
  ["on-surface", "surface-container-high"],
  ["on-surface", "surface-container-highest"],
  ["on-surface-variant", "surface-variant"],
  ["on-surface-variant", "surface-container-highest"],
  ["inverse-on-surface", "inverse-surface"],
  ["inverse-primary", "inverse-surface"],
];

type Palette = ReadonlyMap<string, number>;

function paletteOf(seed: Seed, isDark: boolean): Palette {
  const source = Hct.fromInt(argbFromHex(seed.seed));
  const scheme =
    seed.variant === "tonal"
      ? new SchemeTonalSpot(source, isDark, CONTRAST_LEVEL)
      : new SchemeFidelity(source, isDark, CONTRAST_LEVEL);
  return new Map(ROLES.map(([name, color]) => [name, color.getArgb(scheme)]));
}

function luminance(argb: number): number {
  const channel = (shift: number): number => {
    const c = ((argb >> shift) & 0xff) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(16) + 0.7152 * channel(8) + 0.0722 * channel(0);
}

function contrast(a: number, b: number): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

function colorOf(palette: Palette, name: string): number {
  const argb = palette.get(name);
  if (argb === undefined) {
    throw new Error(`palette has no role ${name}`);
  }
  return argb;
}

// Returns the lowest contrast over PAIRS and the failures below MIN_CONTRAST.
function checkContrast(theme: string, palette: Palette): { min: number; failures: string[] } {
  let min = Number.POSITIVE_INFINITY;
  const failures: string[] = [];
  for (const [text, back] of PAIRS) {
    const ratio = contrast(colorOf(palette, text), colorOf(palette, back));
    console.log(`${theme} ${text} on ${back}: ${ratio.toFixed(2)}`);
    min = Math.min(min, ratio);
    if (ratio < MIN_CONTRAST) {
      failures.push(`${theme}: ${text} on ${back} is ${ratio.toFixed(2)}`);
    }
  }
  return { min, failures };
}

function block(selector: string, palette: Palette): string {
  const lines = ROLES.map(([name]) => `  --${name}: ${hexFromArgb(colorOf(palette, name))};`);
  return `${selector} {\n${lines.join("\n")}\n}\n`;
}

const results: { min: number; failures: string[] }[] = [];
const blocks: string[] = [];
for (const [i, seed] of SEEDS.entries()) {
  const light = paletteOf(seed, false);
  const dark = paletteOf(seed, true);
  results.push(checkContrast(`${seed.name} light`, light), checkContrast(`${seed.name} dark`, dark));
  console.log(`${seed.name} primary: light ${hexFromArgb(colorOf(light, "primary"))}, dark ${hexFromArgb(colorOf(dark, "primary"))}`);
  // The default on Beer's selectors; another colour by its class on <html>,
  // more specific than Beer's "body.dark".
  const html = `:root.color-${seed.name}`;
  blocks.push(
    `/* ${seed.name}: ${seed.seed}, ${seed.variant === "tonal" ? "tonal spot" : "fidelity"} */\n` +
      (i === 0
        ? block(":root,\nbody.light", light) + "\n" + block("body.dark", dark)
        : block(`${html},\n${html} > body.light`, light) + "\n" + block(`${html} > body.dark`, dark)),
  );
}
const failures = results.flatMap((r) => r.failures);
console.log(`minimum contrast: ${Math.min(...results.map((r) => r.min)).toFixed(2)}`);
if (failures.length > 0) {
  console.error(`contrast below ${MIN_CONTRAST}:\n${failures.join("\n")}\npalette.css not written`);
  Deno.exit(1);
}

const css = [
  `/* Generated by scripts/palette.ts (Material 3, standard contrast), do not\n   edit: change the seeds there and run go-task palette. */\n`,
  ...blocks,
].join("\n");
await Deno.writeTextFile(OUT, css);
console.log(`wrote ${OUT.pathname}`);
