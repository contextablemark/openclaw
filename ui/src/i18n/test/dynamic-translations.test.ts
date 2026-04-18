import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStorageMock } from "../../test-helpers/storage.ts";
import * as translate from "../lib/translate.ts";

describe("i18n dynamic translations", () => {
  beforeEach(async () => {
    vi.stubGlobal("localStorage", createStorageMock());
    vi.stubGlobal("navigator", { language: "en-US" } as Navigator);
    localStorage.clear();
    await translate.i18n.setLocale("en");
    translate.i18n.clearDynamicTranslations();
  });

  afterEach(() => {
    translate.i18n.clearDynamicTranslations();
    vi.unstubAllGlobals();
  });

  it("resolves a dynamic flat dotted-key in the current locale", () => {
    translate.i18n.mergeDynamicTranslations("en", {
      "clawgUi.tabs.copilot": "Copilot",
    });
    expect(translate.t("clawgUi.tabs.copilot")).toBe("Copilot");
  });

  it("dynamic translations take precedence over static tree hits", () => {
    // `common.health` already exists in the static English bundle ("Health").
    // Override it via the dynamic layer and confirm the dynamic value wins.
    translate.i18n.mergeDynamicTranslations("en", {
      "common.health": "Wellness",
    });
    expect(translate.t("common.health")).toBe("Wellness");
  });

  it("falls back to default-locale dynamic translations when current locale has none", async () => {
    translate.i18n.mergeDynamicTranslations("en", {
      "clawgUi.tabs.copilot": "Copilot",
    });
    await translate.i18n.setLocale("fr");
    expect(translate.t("clawgUi.tabs.copilot")).toBe("Copilot");
  });

  it("returns the key when no dynamic or static translation exists", () => {
    expect(translate.t("clawgUi.totally.unknown.key")).toBe("clawgUi.totally.unknown.key");
  });

  it("supports parameter substitution for dynamic translations", () => {
    translate.i18n.mergeDynamicTranslations("en", {
      "clawgUi.welcome": "Hello, {name}!",
    });
    expect(translate.t("clawgUi.welcome", { name: "Ada" })).toBe("Hello, Ada!");
  });

  it("subsequent merges add to the dynamic store without dropping earlier keys", () => {
    translate.i18n.mergeDynamicTranslations("en", { "a.one": "1" });
    translate.i18n.mergeDynamicTranslations("en", { "a.two": "2" });
    expect(translate.t("a.one")).toBe("1");
    expect(translate.t("a.two")).toBe("2");
  });

  it("{ replace: true } clears prior dynamic entries for that locale", () => {
    translate.i18n.mergeDynamicTranslations("en", { "a.one": "1" });
    translate.i18n.mergeDynamicTranslations("en", { "a.two": "2" }, { replace: true });
    expect(translate.t("a.one")).toBe("a.one");
    expect(translate.t("a.two")).toBe("2");
  });

  it("clearDynamicTranslations drops every dynamic entry", () => {
    translate.i18n.mergeDynamicTranslations("en", { "a.one": "1" });
    translate.i18n.clearDynamicTranslations();
    expect(translate.t("a.one")).toBe("a.one");
  });

  it("ignores non-string keys and values silently", () => {
    translate.i18n.mergeDynamicTranslations("en", {
      "": "empty-key-skipped",
      "valid.key": "valid",
      // @ts-expect-error — runtime guard should drop non-string values
      "bad.value": 42,
    });
    expect(translate.t("valid.key")).toBe("valid");
    expect(translate.t("")).toBe("");
    expect(translate.t("bad.value")).toBe("bad.value");
  });
});
