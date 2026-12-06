/**
 * Custom themes: four chosen colours (the seeds) → a complete palette, in dark and in light, with
 * the colours used as text adjusted to keep WCAG AA contrast.
 *
 * Only the seeds (and the user's retouches) are stored; the palette is derived each time the
 * window loads, so an improvement here benefits the themes already made. The built-in themes do
 * not go through this: their palettes are the exact values of tokens.json.
 */
import cssVars from "@/theme/cssVars.json";
import tokens from "@/theme/tokens.json";

export type Mode = "dark" | "light";
export type Seed = "primary" | "secondary" | "accent" | "neutral";
/** `#RRGGBB` each. */
export type ThemeSeeds = Record<Seed, string>;

export type DerivedPalette = {
  background: { default: string; paper: string };
  surface: { main: string; elevated: string; hover: string; sunken: string; field: string };
  border: { default: string; active: string };
  text: { primary: string; secondary: string; disabled: string };
  primary: { main: string; text: string; contrastText: string };
  secondary: { main: string; text: string; contrastText: string };
  accent: { main: string; text: string };
  success: { main: string };
  warning: { main: string };
  info: { main: string };
  error: { main: string; contrastText: string };
  backdrop: string;
  shadowColor: string;
};

/** The tokens a theme decides (and a user may retouch), grouped as in the design system. The
 * semantic colours (success, warning, error, info) do not depend on the theme. The core holds
 * the same list (`themes::TOKENS`) and refuses any other key. */
export const TOKEN_GROUPS = {
  backgrounds: ["background.default", "background.paper"],
  surfaces: ["surface.main", "surface.elevated", "surface.hover", "surface.sunken", "surface.field"],
  borders: ["border.default", "border.active"],
  text: ["text.primary", "text.secondary", "text.disabled"],
  brand: [
    "primary.main",
    "primary.text",
    "primary.contrastText",
    "secondary.main",
    "secondary.text",
    "secondary.contrastText",
    "accent.main",
    "accent.text",
  ],
} as const;
export type TokenGroup = keyof typeof TOKEN_GROUPS;
export type TokenPath = (typeof TOKEN_GROUPS)[TokenGroup][number];
export const TOKEN_PATHS: readonly TokenPath[] = Object.values(TOKEN_GROUPS).flat();

export type ThemeOverrides = Partial<Record<Mode, Record<string, string>>>;

/** Semantic colours, the same as the built-in themes'. */
const SEMANTIC = {
  dark: {
    ok: "#4FC48C",
    warn: "#E9A13B",
    err: "#F27474",
    errC: "#140A0A",
    info: "#6FA8F0",
    scrim: "rgba(5,3,10,0.66)",
    sh: "rgba(0,0,0,0.45)",
  },
  light: {
    ok: "#1D7A4C",
    warn: "#94590A",
    err: "#C0302F",
    errC: "#FFFFFF",
    info: "#2560B8",
    scrim: "rgba(20,14,34,0.45)",
    sh: "rgba(40,24,80,0.16)",
  },
} as const;

/** Where the editor starts from when duplicating a built-in theme or « Partir d'un thème ».
 * Deriving these gives palettes close to, but not the same as, tokens.json. */
export const BUILTIN_SEEDS = {
  darkMagician: { primary: "#6C3FC7", secondary: "#3156A3", accent: "#D9A93A", neutral: "#2A1F40" },
  blueEyes: { primary: "#2E6FD1", secondary: "#4A8FA8", accent: "#D9A93A", neutral: "#1B2A40" },
} as const satisfies Record<string, ThemeSeeds>;
export type BuiltinThemeId = keyof typeof BUILTIN_SEEDS;

/** The exact palette of a built-in theme. */
export function builtinPalette(id: BuiltinThemeId, mode: Mode): DerivedPalette {
  return tokens.themes[id][mode];
}

// ── colour arithmetic ──────────────────────────────────────────────────────────────────────

type RGB = [number, number, number];
const hexToRgb = (hex: string): RGB => {
  const digits = hex.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(digits.slice(i, i + 2), 16) / 255) as RGB;
};
const rgbToHex = (rgb: RGB) =>
  "#" +
  rgb
    .map((v) =>
      Math.round(Math.min(1, Math.max(0, v)) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")
    .toUpperCase();

function rgbToHsl([r, g, b]: RGB): RGB {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h /= 6;
  }
  return [h, s, l];
}

function hslToRgb(h: number, s: number, l: number): RGB {
  if (s === 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}
const hsl = (h: number, s: number, l: number) => rgbToHex(hslToRgb(h, s, l));
const lightness = (hex: string) => rgbToHsl(hexToRgb(hex))[2];

export function luminance(hex: string): number {
  const weights = [0.2126, 0.7152, 0.0722];
  return hexToRgb(hex)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * (weights[i] ?? 0), 0);
}

export function contrast(a: string, b: string): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

export const isHex = (value: string) => /^#[0-9A-Fa-f]{6}$/.test(value);

/** What the user typed, as `#RRGGBB` (a missing `#` is added), or null if it is not a colour. */
export function normalizeHex(value: string): string | null {
  const text = value.trim();
  const hex = (text.startsWith("#") ? text : `#${text}`).toUpperCase();
  return isHex(hex) ? hex : null;
}

/** Lightens (on a dark background) or darkens (on a light one) `fg`, keeping its hue and
 * saturation, until it reaches `target` against `bg`. */
export function fitContrast(fg: string, bg: string, target: number): string {
  const [h, s, start] = rgbToHsl(hexToRgb(fg));
  const direction = luminance(bg) < 0.2 ? 1 : -1;
  let l = start;
  let out = fg;
  for (let i = 0; i < 80 && contrast(out, bg) < target; i++) {
    l = Math.min(1, Math.max(0, l + direction * 0.012));
    out = hsl(h, s, l);
  }
  return out;
}

const onColor = (bg: string, dark: boolean) => {
  const white = "#FFFFFF";
  const ink = dark ? "#120E18" : "#14111C";
  return contrast(white, bg) >= contrast(ink, bg) ? white : ink;
};

/** A button's fill: unchanged when white or dark text reaches 4.5:1 on it; otherwise darkened
 * (hue kept) until white text does. That is the case of mid tones (#B45F8B, #2B80FF…). */
const fillFor = (colour: string, dark: boolean) =>
  contrast(onColor(colour, dark), colour) >= 4.5 ? colour : fitContrast(colour, "#FFFFFF", 4.5);

// ── derivation ────────────────────────────────────────────────────────────────────────────

export function derivePalette(seeds: ThemeSeeds, mode: Mode): DerivedPalette {
  const [hn, s0] = rgbToHsl(hexToRgb(seeds.neutral));
  const sn = Math.min(s0, 0.4);
  const dark = mode === "dark";
  const n = dark
    ? {
        bg: hsl(hn, sn * 0.45, 0.065),
        paper: hsl(hn, sn * 0.4, 0.095),
        surf: hsl(hn, sn * 0.38, 0.115),
        elev: hsl(hn, sn * 0.36, 0.145),
        hover: hsl(hn, sn * 0.34, 0.18),
        sunk: hsl(hn, sn * 0.45, 0.07),
        bd: hsl(hn, sn * 0.3, 0.23),
        tx: hsl(hn, sn * 0.4, 0.94),
        tx2: hsl(hn, sn * 0.18, 0.72),
        tx3: hsl(hn, sn * 0.12, 0.46),
      }
    : {
        bg: hsl(hn, sn * 0.5, 0.965),
        paper: "#FFFFFF",
        surf: "#FFFFFF",
        elev: "#FFFFFF",
        hover: hsl(hn, sn * 0.6, 0.955),
        sunk: hsl(hn, sn * 0.4, 0.93),
        bd: hsl(hn, sn * 0.3, 0.86),
        tx: hsl(hn, sn * 0.4, 0.1),
        tx2: hsl(hn, sn * 0.18, 0.38),
        tx3: hsl(hn, sn * 0.12, 0.66),
      };
  const field = dark ? n.sunk : "#FFFFFF";
  const primaryFill = fillFor(seeds.primary, dark);
  const secondaryFill = fillFor(seeds.secondary, dark);
  const grounds: Grounds = {
    surfaces: [n.bg, n.paper, n.surf, n.elev, n.sunk],
    primary: primaryFill,
    secondary: secondaryFill,
    accent: seeds.accent,
  };
  const primaryText = fitOn(seeds.primary, groundsFor("link", grounds), 4.5);
  const semantic = SEMANTIC[mode];
  return {
    background: { default: n.bg, paper: n.paper },
    surface: { main: n.surf, elevated: n.elev, hover: n.hover, sunken: n.sunk, field },
    border: {
      default: n.bd,
      active: dark ? primaryText : fitOn(seeds.primary, groundsFor("border", grounds), 3),
    },
    text: {
      primary: fitOn(n.tx, groundsFor("text", grounds), 4.5),
      secondary: fitOn(n.tx2, groundsFor("text", grounds), 4.5),
      disabled: n.tx3,
    },
    primary: { main: primaryFill, text: primaryText, contrastText: onColor(primaryFill, dark) },
    secondary: {
      main: secondaryFill,
      text: fitOn(seeds.secondary, groundsFor("secondary", grounds), 4.5),
      contrastText: onColor(secondaryFill, dark),
    },
    accent: { main: seeds.accent, text: fitOn(seeds.accent, groundsFor("accent", grounds), 4.5) },
    success: { main: semantic.ok },
    warning: { main: semantic.warn },
    info: { main: semantic.info },
    error: { main: semantic.err, contrastText: semantic.errC },
    backdrop: semantic.scrim,
    shadowColor: semantic.sh,
  };
}

// ── where text sits ───────────────────────────────────────────────────────────────────────

/** The backgrounds text is put on: every surface (dialogs are elevated, panels sunken), and the
 * brand colours laid over them at the strongest opacity the interface uses with that text
 * (`bg-primary/18 text-primary-text`, `bg-accent/15 text-accent-text`, a selected row's
 * `bg-primary/12` under ordinary text). */
type Grounds = { surfaces: string[]; primary: string; secondary: string; accent: string };
type TextRole = "text" | "link" | "secondary" | "accent" | "border";

const TINTS: Record<TextRole, [keyof Omit<Grounds, "surfaces">, number] | null> = {
  text: ["primary", 0.12],
  link: ["primary", 0.18],
  secondary: ["secondary", 0.15],
  accent: ["accent", 0.15],
  border: null,
};

/** `top` at `alpha` over `bottom`, as the browser composites it. */
function mix(top: string, bottom: string, alpha: number): string {
  const a = hexToRgb(top);
  const b = hexToRgb(bottom);
  return rgbToHex(a.map((v, i) => v * alpha + (b[i] ?? 0) * (1 - alpha)) as RGB);
}

function groundsFor(role: TextRole, grounds: Grounds): string[] {
  const tint = TINTS[role];
  if (!tint) return grounds.surfaces;
  const [colour, alpha] = tint;
  return [...grounds.surfaces, ...grounds.surfaces.map((surface) => mix(grounds[colour], surface, alpha))];
}

/** `fg` moved until it reaches `target` on every one of `grounds` (they are all on the same
 * side, dark or light, so each step only goes further the same way). */
const fitOn = (fg: string, grounds: string[], target: number) =>
  grounds.reduce((colour, ground) => fitContrast(colour, ground, target), fg);

/** Of `grounds`, the one where `fg` reads worst. */
function hardestGround(grounds: string[], fg: string): string {
  return grounds.reduce((worst, ground) => (contrast(fg, ground) < contrast(fg, worst) ? ground : worst));
}

const groundsOf = (p: DerivedPalette): Grounds => ({
  surfaces: [p.background.default, p.background.paper, p.surface.main, p.surface.elevated, p.surface.sunken],
  primary: p.primary.main,
  secondary: p.secondary.main,
  accent: p.accent.main,
});

export function getToken(palette: DerivedPalette, path: string): string {
  const value = path
    .split(".")
    .reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], palette);
  if (typeof value !== "string") throw new Error(`unknown token ${path}`);
  return value;
}

/** The palette with the user's retouches for that mode (only valid tokens and colours). */
export function applyOverrides(
  palette: DerivedPalette,
  overrides: Partial<Record<string, string>> | undefined,
): DerivedPalette {
  const out = structuredClone(palette);
  for (const [path, value] of Object.entries(overrides ?? {})) {
    if (!value || !isHex(value) || !(TOKEN_PATHS as readonly string[]).includes(path)) continue;
    const [group, key] = path.split(".") as [string, string];
    const node = (out as unknown as Record<string, Record<string, string> | undefined>)[group];
    if (node) node[key] = value.toUpperCase();
  }
  return out;
}

/** A custom theme's palette: derived from its seeds, then retouched. */
export function customPalette(
  theme: { seeds: ThemeSeeds; overrides?: ThemeOverrides | null },
  mode: Mode,
): DerivedPalette {
  return applyOverrides(derivePalette(theme.seeds, mode), theme.overrides?.[mode]);
}

// ── audit ─────────────────────────────────────────────────────────────────────────────────

export type AuditKey = "text" | "text2" | "link" | "accent" | "onPrimary" | "onSecondary" | "border";
export type AuditRow = { key: AuditKey; fg: string; bg: string; ratio: number; target: number; ok: boolean };

/** The seven checks of the « Lisibilité (AA) » panel; labels are i18n keys (`themeEditor.audit.*`).
 * Each text is checked where it reads worst: on any surface, or on its tinted background. */
export function auditPalette(p: DerivedPalette): AuditRow[] {
  const grounds = groundsOf(p);
  const on = (role: TextRole, fg: string) => hardestGround(groundsFor(role, grounds), fg);
  const rows: [AuditKey, string, string, number][] = [
    ["text", p.text.primary, on("text", p.text.primary), 4.5],
    ["text2", p.text.secondary, on("text", p.text.secondary), 4.5],
    ["link", p.primary.text, on("link", p.primary.text), 4.5],
    ["accent", p.accent.text, on("accent", p.accent.text), 4.5],
    ["onPrimary", p.primary.contrastText, p.primary.main, 4.5],
    ["onSecondary", p.secondary.contrastText, p.secondary.main, 4.5],
    ["border", p.border.active, on("border", p.border.active), 3],
  ];
  return rows.map(([key, fg, bg, target]) => {
    const ratio = contrast(fg, bg);
    return { key, fg, bg, ratio, target, ok: ratio >= target };
  });
}

export type Adjustment = {
  seed: "primary" | "secondary" | "accent";
  /** `text`: the colour used as text; `fill`: a button's background (a mid tone darkened). */
  usage: "text" | "fill";
  from: string;
  to: string;
  direction: "lighter" | "darker";
  /** Lightness moved by more than 0.28: the colour changes character, say so. */
  strong: boolean;
};

/** The chosen colours the derivation changed to stay readable. */
export function adjustments(seeds: ThemeSeeds, p: DerivedPalette): Adjustment[] {
  const rows: [Adjustment["seed"], Adjustment["usage"], string][] = [
    ["primary", "fill", p.primary.main],
    ["secondary", "fill", p.secondary.main],
    ["primary", "text", p.primary.text],
    ["secondary", "text", p.secondary.text],
    ["accent", "text", p.accent.text],
  ];
  return rows
    .filter(([seed, , to]) => to.toUpperCase() !== seeds[seed].toUpperCase())
    .map(([seed, usage, to]) => {
      const moved = lightness(to) - lightness(seeds[seed]);
      return {
        seed,
        usage,
        from: seeds[seed],
        to,
        direction: moved > 0 ? "lighter" : "darker",
        strong: Math.abs(moved) > 0.28,
      };
    });
}

// ── CSS ───────────────────────────────────────────────────────────────────────────────────

const VARS = Object.entries(cssVars.vars);

/** The palette as the CSS variables the utilities read (`--ygo-paper`…), plus `color-scheme`. */
export function paletteVars(palette: DerivedPalette, mode: Mode): Record<string, string> {
  const out: Record<string, string> = { colorScheme: mode };
  for (const [path, name] of VARS) out[`--ygo-${name}`] = getToken(palette, path);
  return out;
}

/** A rule applying the palette wherever `selector` matches, as tokens.css does for built-ins. */
export function paletteRule(selector: string, palette: DerivedPalette, mode: Mode): string {
  const lines = VARS.map(([path, name]) => `  --ygo-${name}: ${getToken(palette, path)};`);
  return `${selector} {\n  color-scheme: ${mode};\n${lines.join("\n")}\n}`;
}
