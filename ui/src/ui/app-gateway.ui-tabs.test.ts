import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { i18n } from "../i18n/index.ts";
import { createStorageMock } from "../test-helpers/storage.ts";
import { applyExtensionTabsFromHello } from "./app-gateway.ts";
import type { GatewayHelloOk } from "./gateway.ts";
import {
  getExtensionTabById,
  getSlotContribution,
  setExtensionSlots,
  setExtensionTabs,
} from "./navigation.ts";

function makeHello(uiTabs?: unknown, uiSlots?: unknown): GatewayHelloOk {
  return {
    type: "hello-ok",
    protocol: 1,
    server: { version: "test", connId: "c1" },
    features: { methods: [], events: [] },
    snapshot: {} as GatewayHelloOk["snapshot"],
    policy: { maxPayload: 1, maxBufferedBytes: 1, tickIntervalMs: 1 },
    ...(uiTabs !== undefined ? { uiTabs } : {}),
    ...(uiSlots !== undefined ? { uiSlots } : {}),
  } as GatewayHelloOk;
}

describe("applyExtensionTabsFromHello", () => {
  beforeEach(async () => {
    vi.stubGlobal("localStorage", createStorageMock());
    vi.stubGlobal("navigator", { language: "en-US" } as Navigator);
    await i18n.setLocale("en");
    i18n.clearDynamicTranslations();
    setExtensionTabs([]);
  });

  afterEach(() => {
    setExtensionTabs([]);
    setExtensionSlots([]);
    i18n.clearDynamicTranslations();
    vi.unstubAllGlobals();
  });

  it("is a no-op when hello has no uiTabs", () => {
    applyExtensionTabsFromHello(makeHello());
    expect(getExtensionTabById("copilot")).toBeUndefined();
  });

  it("installs contributions from hello into the extension registry", () => {
    applyExtensionTabsFromHello(
      makeHello([
        {
          id: "copilot",
          group: "chat",
          kind: "module",
          url: "/v1/clawg-ui/ui/mount.js",
          label: "Copilot",
          source: { kind: "plugin", pluginId: "clawg-ui" },
        },
      ]),
    );
    expect(getExtensionTabById("copilot")?.url).toBe("/v1/clawg-ui/ui/mount.js");
  });

  it("merges contribution translations into the i18n store", () => {
    applyExtensionTabsFromHello(
      makeHello([
        {
          id: "copilot",
          group: "chat",
          kind: "module",
          url: "/x",
          labelI18nKey: "clawgUi.tabs.copilot",
          translations: { en: { "clawgUi.tabs.copilot": "Copilot" } },
          source: { kind: "plugin", pluginId: "clawg-ui" },
        },
      ]),
    );
    expect(i18n.t("clawgUi.tabs.copilot")).toBe("Copilot");
  });

  it("clears prior dynamic translations before installing the new bundle", () => {
    // Seed a stale translation as if a prior hello had installed it.
    i18n.mergeDynamicTranslations("en", { "old.key": "stale" });
    expect(i18n.t("old.key")).toBe("stale");
    applyExtensionTabsFromHello(
      makeHello([
        {
          id: "copilot",
          group: "chat",
          kind: "module",
          url: "/x",
          label: "Copilot",
          translations: { en: { "new.key": "fresh" } },
          source: { kind: "plugin", pluginId: "clawg-ui" },
        },
      ]),
    );
    expect(i18n.t("old.key")).toBe("old.key");
    expect(i18n.t("new.key")).toBe("fresh");
  });

  it("tolerates a non-array uiTabs field without throwing", () => {
    expect(() => applyExtensionTabsFromHello(makeHello("not-an-array"))).not.toThrow();
    expect(getExtensionTabById("copilot")).toBeUndefined();
  });

  it("installs slot contributions from hello.uiSlots into the slot registry", () => {
    applyExtensionTabsFromHello(
      makeHello(undefined, [
        {
          id: "copilot-surface",
          slot: "chat.surface",
          kind: "module",
          url: "/v1/clawg-ui/ui/mount.js",
          source: { kind: "plugin", pluginId: "clawg-ui" },
        },
      ]),
    );
    expect(getSlotContribution("chat.surface")?.id).toBe("copilot-surface");
  });

  it("clears stale slot registrations on reconnect", () => {
    applyExtensionTabsFromHello(
      makeHello(undefined, [
        {
          id: "copilot-surface",
          slot: "chat.surface",
          kind: "module",
          url: "/x",
          source: { kind: "plugin", pluginId: "clawg-ui" },
        },
      ]),
    );
    expect(getSlotContribution("chat.surface")).toBeDefined();
    applyExtensionTabsFromHello(makeHello(undefined, []));
    expect(getSlotContribution("chat.surface")).toBeUndefined();
  });

  it("merges slot contribution translations into the i18n store", () => {
    applyExtensionTabsFromHello(
      makeHello(undefined, [
        {
          id: "copilot-surface",
          slot: "chat.surface",
          kind: "module",
          url: "/x",
          translations: { en: { "clawgUi.copilot.title": "Copilot" } },
          source: { kind: "plugin", pluginId: "clawg-ui" },
        },
      ]),
    );
    expect(i18n.t("clawgUi.copilot.title")).toBe("Copilot");
  });

  it("tolerates a non-array uiSlots field without throwing", () => {
    expect(() => applyExtensionTabsFromHello(makeHello(undefined, "not-an-array"))).not.toThrow();
    expect(getSlotContribution("chat.surface")).toBeUndefined();
  });
});
