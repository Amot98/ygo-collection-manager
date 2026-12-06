import tokens from "@/theme/tokens.json";
import {
  adjustments,
  applyOverrides,
  auditPalette,
  BUILTIN_SEEDS,
  builtinPalette,
  derivePalette,
  normalizeHex,
  paletteVars,
  type Mode,
  type ThemeSeeds,
} from "@/theme/derive";

const MODES: Mode[] = ["dark", "light"];

/** A deterministic generator, so a failure names a case that can be replayed. */
function random(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}
const next = random(42);
const randomHex = () =>
  "#" +
  Math.floor(next() * 0x1000000)
    .toString(16)
    .padStart(6, "0")
    .toUpperCase();

const EDGE: ThemeSeeds[] = [
  { primary: "#FFFF00", secondary: "#000000", accent: "#808080", neutral: "#FF0000" },
  { primary: "#000000", secondary: "#FFFF00", accent: "#FFFFFF", neutral: "#000000" },
  { primary: "#808080", secondary: "#808080", accent: "#808080", neutral: "#808080" },
  { primary: "#FF0000", secondary: "#FF0000", accent: "#FF0000", neutral: "#FFFFFF" },
  { primary: "#B45F8B", secondary: "#2B80FF", accent: "#B45F8B", neutral: "#2B80FF" },
  { primary: "#2B80FF", secondary: "#B45F8B", accent: "#FFF8E0", neutral: "#FFFF00" },
  { primary: "#FFFFFF", secondary: "#FFFFFF", accent: "#FAFAFA", neutral: "#FFFFFF" },
];
const RANDOM: ThemeSeeds[] = Array.from({ length: 1012 }, () => ({
  primary: randomHex(),
  secondary: randomHex(),
  accent: randomHex(),
  neutral: randomHex(),
}));

describe("derivePalette", () => {
  it.each(EDGE)("passes the seven checks on edge seeds %o", (seeds) => {
    for (const mode of MODES) {
      const failed = auditPalette(derivePalette(seeds, mode)).filter((row) => !row.ok);
      expect(failed, mode).toEqual([]);
    }
  });

  it("passes the seven checks on 1 012 random seeds, in dark and in light", () => {
    const failures = RANDOM.flatMap((seeds) =>
      MODES.flatMap((mode) =>
        auditPalette(derivePalette(seeds, mode))
          .filter((row) => !row.ok)
          .map((row) => `${mode} ${JSON.stringify(seeds)} ${row.key} ${row.ratio.toFixed(2)}`),
      ),
    );
    expect(failures).toEqual([]);
  });

  it("only produces #RRGGBB colours for the theme tokens", () => {
    const palette = derivePalette(RANDOM[0] as ThemeSeeds, "dark");
    const vars = paletteVars(palette, "dark");
    for (const [name, value] of Object.entries(vars)) {
      if (["--ygo-backdrop", "--ygo-shadow-color", "colorScheme"].includes(name)) continue;
      expect(value, name).toMatch(/^#[0-9A-F]{6}$/);
    }
  });

  it("keeps the semantic colours of the built-in themes", () => {
    for (const mode of MODES) {
      const derived = derivePalette(BUILTIN_SEEDS.blueEyes, mode);
      const builtin = tokens.themes.darkMagician[mode];
      expect(derived.success).toEqual(builtin.success);
      expect(derived.warning).toEqual(builtin.warning);
      expect(derived.error).toEqual(builtin.error);
    }
  });
});

describe("adjustments", () => {
  it("flags a pale yellow accent as a strong change in light mode", () => {
    const seeds = { ...BUILTIN_SEEDS.darkMagician, accent: "#F2D25C" };
    const list = adjustments(seeds, derivePalette(seeds, "light"));
    expect(list).toContainEqual(
      expect.objectContaining({ seed: "accent", usage: "text", direction: "darker", strong: true }),
    );
  });

  it("darkens the fill of a mid tone so that white text reads on it", () => {
    const seeds = { ...BUILTIN_SEEDS.darkMagician, primary: "#B45F8B" };
    const palette = derivePalette(seeds, "dark");
    expect(palette.primary.main).not.toBe("#B45F8B");
    expect(adjustments(seeds, palette)).toContainEqual(
      expect.objectContaining({ seed: "primary", usage: "fill", direction: "darker" }),
    );
  });

  it("is empty when nothing had to move", () => {
    const seeds = { primary: "#6C3FC7", secondary: "#3156A3", accent: "#E4BC5C", neutral: "#2A1F40" };
    const palette = derivePalette(seeds, "dark");
    expect(adjustments(seeds, palette).filter((a) => a.usage === "fill")).toEqual([]);
  });
});

describe("built-in themes", () => {
  it("are the exact values of tokens.json", () => {
    for (const id of ["darkMagician", "blueEyes"] as const) {
      for (const mode of MODES) expect(builtinPalette(id, mode)).toEqual(tokens.themes[id][mode]);
    }
  });
});

describe("overrides and input", () => {
  it("retouch only known tokens with valid colours", () => {
    const palette = derivePalette(BUILTIN_SEEDS.darkMagician, "dark");
    const retouched = applyOverrides(palette, {
      "accent.text": "#abcdef",
      "success.main": "#000000",
      "text.primary": "white",
    });
    expect(retouched.accent.text).toBe("#ABCDEF");
    expect(retouched.success.main).toBe(palette.success.main);
    expect(retouched.text.primary).toBe(palette.text.primary);
    expect(palette.accent.text).not.toBe("#ABCDEF");
  });

  it("accept a code typed without # and in lower case", () => {
    expect(normalizeHex("d9a93a")).toBe("#D9A93A");
    expect(normalizeHex(" #D9A93A ")).toBe("#D9A93A");
    expect(normalizeHex("#D9A93")).toBeNull();
    expect(normalizeHex("gold")).toBeNull();
  });
});
