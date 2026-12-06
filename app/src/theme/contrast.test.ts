/**
 * The contrast rule (docs/DESIGN.md) as a test: every pair the UI puts text on must reach WCAG AA (4.5:1) in every
 * theme and mode. A new theme passes this or does not ship.
 */
import tokens from "@/theme/tokens.json";

type Palette = Record<string, Record<string, string> | string>;

const get = (palette: Palette, path: string): string => {
  const value = path
    .split(".")
    .reduce<unknown>((node, key) => (node as Record<string, unknown>)?.[key], palette);
  if (typeof value !== "string") throw new Error(`missing token ${path}`);
  return value;
};

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [
    number,
    number,
    number,
  ];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(foreground: string, background: string): number {
  const [light, dark] = [luminance(foreground), luminance(background)].sort((a, b) => b - a) as [
    number,
    number,
  ];
  return (light + 0.05) / (dark + 0.05);
}

const PAIRS: [foreground: string, background: string][] = [
  ["text.primary", "background.paper"],
  ["text.secondary", "background.paper"],
  ["primary.text", "background.paper"],
  ["accent.text", "background.paper"],
  ["primary.contrastText", "primary.main"],
  ["secondary.contrastText", "secondary.main"],
  ["error.main", "background.paper"],
  ["success.main", "background.paper"],
  ["warning.main", "background.paper"],
];

const palettes = Object.entries(tokens.themes).flatMap(([theme, modes]) =>
  Object.entries(modes).map(([mode, palette]) => ({ name: `${theme}/${mode}`, palette: palette as Palette })),
);

describe("palette contrast (WCAG AA)", () => {
  it("covers the four theme × mode combinations", () => {
    expect(palettes.map((p) => p.name).sort()).toEqual([
      "blueEyes/dark",
      "blueEyes/light",
      "darkMagician/dark",
      "darkMagician/light",
    ]);
  });

  describe.each(palettes)("$name", ({ palette }) => {
    it.each(PAIRS)("%s on %s ≥ 4.5:1", (foreground, background) => {
      expect(contrast(get(palette, foreground), get(palette, background))).toBeGreaterThanOrEqual(4.5);
    });
  });
});
