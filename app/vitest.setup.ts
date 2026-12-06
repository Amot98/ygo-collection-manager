import * as matchers from "@testing-library/jest-dom/matchers";
// Types only: the matchers on `expect`. The runtime registration is below.
import type {} from "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import i18n from "@/i18n";

// Extends the very `expect` the tests use (the global one): the package's own vitest entry
// imports it from "vitest", and once in a while the two were not the same instance.
expect.extend(matchers);

// jsdom has no layout; the router scrolls on navigation.
window.scrollTo = () => {};

// Each test starts from the defaults: French, and a document without a theme from a previous test.
beforeEach(async () => {
  await i18n.changeLanguage("fr");
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.mode;
});

afterEach(() => cleanup());
