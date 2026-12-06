import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/**
 * tailwind-merge must know the theme's own text sizes: without this it reads `text-body-strong`
 * as a colour and drops it when a `text-fg-*` colour follows.
 */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [
        { text: ["h1", "h2", "h3", "stat", "stat-sm", "body", "body-strong", "caption", "overline", "code"] },
      ],
      shadow: [{ shadow: ["e2", "e3"] }],
    },
  },
});

/** Joins class names, letting a later Tailwind utility override an earlier one of its kind. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
