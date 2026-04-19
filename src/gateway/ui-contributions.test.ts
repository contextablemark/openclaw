import { describe, expect, it } from "vitest";
import type { OpenClawConfig } from "../config/types.openclaw.js";
import type { UiSlotContribution, UiTabContribution } from "../config/types.ui-contributions.js";
import {
  aggregateUiContributions,
  aggregateUiContributionsForConfig,
  aggregateUiSlotContributions,
  aggregateUiSlotContributionsForConfig,
  type PluginUiSlotSource,
  type PluginUiTabSource,
} from "./ui-contributions.js";

function addition(overrides: Partial<UiTabContribution> = {}): UiTabContribution {
  return {
    id: "copilot",
    group: "chat",
    kind: "module",
    url: "/v1/clawg-ui/ui/mount.js",
    label: "Copilot",
    ...overrides,
  };
}

function replacement(overrides: Partial<UiTabContribution> = {}): UiTabContribution {
  return {
    id: "copilot-chat",
    replaces: "chat",
    kind: "module",
    url: "/v1/clawg-ui/ui/mount.js",
    ...overrides,
  };
}

describe("aggregateUiContributions", () => {
  it("returns empty result when no contributions are provided", () => {
    const result = aggregateUiContributions({});
    expect(result.contributions).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it("accepts a same-origin addition with a group", () => {
    const result = aggregateUiContributions({
      configContributions: [addition()],
    });
    expect(result.warnings).toEqual([]);
    expect(result.contributions).toHaveLength(1);
    expect(result.contributions[0]?.id).toBe("copilot");
  });

  it("accepts a replacement of a built-in", () => {
    const result = aggregateUiContributions({
      configContributions: [replacement()],
    });
    expect(result.warnings).toEqual([]);
    expect(result.contributions).toHaveLength(1);
    expect(result.contributions[0]?.replaces).toBe("chat");
  });

  it("rejects an id that collides with a built-in", () => {
    const result = aggregateUiContributions({
      configContributions: [addition({ id: "chat" })],
    });
    expect(result.contributions).toEqual([]);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]?.code).toBe("reserved-builtin-id");
  });

  it("rejects an addition with no group and no replaces", () => {
    const result = aggregateUiContributions({
      configContributions: [addition({ group: undefined })],
    });
    expect(result.contributions).toEqual([]);
    expect(result.warnings[0]?.code).toBe("missing-group");
  });

  it("keeps only the first of duplicate ids and warns for the rest", () => {
    const result = aggregateUiContributions({
      configContributions: [addition(), addition({ label: "Second" })],
    });
    expect(result.contributions).toHaveLength(1);
    expect(result.contributions[0]?.label).toBe("Copilot");
    expect(result.warnings[0]?.code).toBe("duplicate-id");
  });

  it("keeps only the first replacement of a given built-in and warns", () => {
    const result = aggregateUiContributions({
      configContributions: [
        replacement(),
        replacement({ id: "another-chat", url: "/v1/other/ui/mount.js" }),
      ],
    });
    expect(result.contributions).toHaveLength(1);
    expect(result.contributions[0]?.id).toBe("copilot-chat");
    expect(result.warnings[0]?.code).toBe("duplicate-replacement");
  });

  it("drops disabled contributions with a warning", () => {
    const result = aggregateUiContributions({
      configContributions: [addition({ disabled: true })],
    });
    expect(result.contributions).toEqual([]);
    expect(result.warnings[0]?.code).toBe("disabled");
  });

  it("allows https urls whose origin is in the allowlist", () => {
    const result = aggregateUiContributions({
      configContributions: [addition({ url: "https://extensions.example.com/mount.js" })],
      allowedCrossOrigins: ["https://extensions.example.com"],
    });
    expect(result.warnings).toEqual([]);
    expect(result.contributions).toHaveLength(1);
  });

  it("rejects cross-origin urls whose origin is not allowlisted", () => {
    const result = aggregateUiContributions({
      configContributions: [addition({ url: "https://evil.example.com/mount.js" })],
      allowedCrossOrigins: ["https://extensions.example.com"],
    });
    expect(result.contributions).toEqual([]);
    expect(result.warnings[0]?.code).toBe("cross-origin-blocked");
  });

  it("rejects non-http(s) schemes", () => {
    const result = aggregateUiContributions({
      configContributions: [addition({ url: "file:///etc/passwd" })],
      allowedCrossOrigins: ["file:///"],
    });
    expect(result.contributions).toEqual([]);
    expect(result.warnings[0]?.code).toBe("cross-origin-blocked");
  });

  it("treats leading-slash paths as same-origin without needing an allowlist", () => {
    const result = aggregateUiContributions({
      configContributions: [addition({ url: "/v1/some-plugin/ui/mount.js" })],
    });
    expect(result.warnings).toEqual([]);
    expect(result.contributions).toHaveLength(1);
  });

  it("preserves contribution order across a mixed batch", () => {
    const result = aggregateUiContributions({
      configContributions: [
        addition({ id: "a", group: "chat" }),
        replacement({ id: "replace-config" }),
        addition({ id: "b", group: "settings" }),
      ],
    });
    expect(result.contributions.map((c) => c.id)).toEqual(["a", "replace-config", "b"]);
  });

  it("deep-clones translations so callers cannot mutate the aggregated result", () => {
    const original = addition({
      translations: { en: { "copilot.tabs.copilot": "Copilot" } },
    });
    const result = aggregateUiContributions({ configContributions: [original] });
    const aggregated = result.contributions[0];
    expect(aggregated?.translations?.en?.["copilot.tabs.copilot"]).toBe("Copilot");
    expect(aggregated?.translations).not.toBe(original.translations);
    expect(aggregated?.translations?.en).not.toBe(original.translations?.en);
  });

  it("tags config contributions with a config source", () => {
    const result = aggregateUiContributions({ configContributions: [addition()] });
    expect(result.contributions[0]?.source).toEqual({ kind: "config" });
  });

  it("accepts plugin contributions and tags them with the plugin id", () => {
    const result = aggregateUiContributions({
      pluginContributions: [{ pluginId: "clawg-ui", tabs: [addition()] }],
    });
    expect(result.warnings).toEqual([]);
    expect(result.contributions).toHaveLength(1);
    expect(result.contributions[0]?.source).toEqual({ kind: "plugin", pluginId: "clawg-ui" });
  });

  it("flags additions missing both labelI18nKey and label", () => {
    const result = aggregateUiContributions({
      configContributions: [addition({ label: undefined })],
    });
    expect(result.contributions).toEqual([]);
    expect(result.warnings[0]?.code).toBe("missing-label");
  });

  it("does not flag replacements missing a label (inherit from built-in)", () => {
    const result = aggregateUiContributions({
      configContributions: [replacement({ label: undefined })],
    });
    expect(result.warnings).toEqual([]);
    expect(result.contributions).toHaveLength(1);
  });

  it("config shadows plugin when both declare the same id", () => {
    const result = aggregateUiContributions({
      pluginContributions: [{ pluginId: "clawg-ui", tabs: [addition({ label: "Plugin label" })] }],
      configContributions: [addition({ label: "Admin override" })],
    });
    expect(result.contributions).toHaveLength(1);
    expect(result.contributions[0]?.label).toBe("Admin override");
    expect(result.contributions[0]?.source).toEqual({ kind: "config" });
    expect(result.warnings.map((w) => w.code)).toContain("shadowed-by-config");
  });

  it("config replacement overrides a plugin replacement of the same built-in", () => {
    const result = aggregateUiContributions({
      pluginContributions: [
        {
          pluginId: "clawg-ui",
          tabs: [replacement({ id: "plugin-chat" })],
        },
      ],
      configContributions: [replacement({ id: "plugin-chat", label: "Admin" })],
    });
    // Config entry with same id replaces the plugin entry; only one
    // replacement of "chat" exists, so no duplicate-replacement warning.
    expect(result.contributions).toHaveLength(1);
    expect(result.contributions[0]?.source).toEqual({ kind: "config" });
    expect(result.warnings.map((w) => w.code)).toContain("shadowed-by-config");
    expect(result.warnings.map((w) => w.code)).not.toContain("duplicate-replacement");
  });

  it("rejects plugin entry that collides with an already-claimed replacement slot", () => {
    const result = aggregateUiContributions({
      pluginContributions: [
        {
          pluginId: "first",
          tabs: [replacement({ id: "first-chat" })],
        },
        {
          pluginId: "second",
          tabs: [replacement({ id: "second-chat" })],
        },
      ],
    });
    expect(result.contributions).toHaveLength(1);
    expect(result.contributions[0]?.id).toBe("first-chat");
    expect(result.warnings[0]?.code).toBe("duplicate-replacement");
    expect(result.warnings[0]?.source).toEqual({ kind: "plugin", pluginId: "second" });
  });

  it("processes plugin contributions before config contributions", () => {
    const result = aggregateUiContributions({
      pluginContributions: [{ pluginId: "alpha", tabs: [addition({ id: "alpha-tab" })] }],
      configContributions: [addition({ id: "admin-tab" })],
    });
    expect(result.contributions.map((c) => c.id)).toEqual(["alpha-tab", "admin-tab"]);
  });

  it("handles multi-plugin contribution groups", () => {
    const result = aggregateUiContributions({
      pluginContributions: [
        {
          pluginId: "clawg-ui",
          tabs: [addition({ id: "copilot", group: "chat" })],
        },
        {
          pluginId: "memory-rebac",
          tabs: [addition({ id: "memory", group: "agent" })],
        },
      ],
    });
    expect(result.warnings).toEqual([]);
    expect(result.contributions.map((c) => c.id)).toEqual(["copilot", "memory"]);
    expect(result.contributions[0]?.source).toEqual({ kind: "plugin", pluginId: "clawg-ui" });
    expect(result.contributions[1]?.source).toEqual({
      kind: "plugin",
      pluginId: "memory-rebac",
    });
  });
});

describe("aggregateUiContributionsForConfig", () => {
  const baseConfig: OpenClawConfig = {};

  function configWith(overrides: Partial<OpenClawConfig["gateway"]> = {}): OpenClawConfig {
    return {
      ...baseConfig,
      gateway: {
        ...overrides,
        controlUi: {
          ...overrides.controlUi,
        },
      },
    };
  }

  function bundledPlugin(
    id: string,
    uiTabs: UiTabContribution[],
    overrides: Partial<PluginUiTabSource> = {},
  ): PluginUiTabSource {
    return { id, origin: "bundled", enabledByDefault: true, uiTabs, ...overrides };
  }

  it("returns tabs from enabled bundled plugins without touching the filesystem", () => {
    const result = aggregateUiContributionsForConfig({
      config: configWith(),
      pluginSources: [bundledPlugin("clawg-ui", [addition()])],
    });
    expect(result.warnings).toEqual([]);
    expect(result.contributions).toHaveLength(1);
    expect(result.contributions[0]?.source).toEqual({ kind: "plugin", pluginId: "clawg-ui" });
  });

  it("filters out disabled plugins", () => {
    const config: OpenClawConfig = {
      ...baseConfig,
      plugins: { entries: { "clawg-ui": { enabled: false } } },
    };
    const result = aggregateUiContributionsForConfig({
      config,
      pluginSources: [bundledPlugin("clawg-ui", [addition()])],
    });
    expect(result.contributions).toEqual([]);
  });

  it("filters out workspace plugins unless explicitly allowed", () => {
    const result = aggregateUiContributionsForConfig({
      config: configWith(),
      pluginSources: [
        {
          id: "workspace-tab",
          origin: "workspace",
          enabledByDefault: false,
          uiTabs: [addition({ id: "workspace-tab" })],
        },
      ],
    });
    expect(result.contributions).toEqual([]);
  });

  it("keeps workspace plugins explicitly allowed via config", () => {
    const config: OpenClawConfig = {
      ...baseConfig,
      plugins: {
        allow: ["workspace-tab"],
        entries: { "workspace-tab": { enabled: true } },
      },
    };
    const result = aggregateUiContributionsForConfig({
      config,
      pluginSources: [
        {
          id: "workspace-tab",
          origin: "workspace",
          enabledByDefault: false,
          uiTabs: [addition({ id: "workspace-tab" })],
        },
      ],
    });
    expect(result.contributions).toHaveLength(1);
  });

  it("merges admin-declared tabExtensions with enabled plugin tabs", () => {
    const config: OpenClawConfig = {
      gateway: {
        controlUi: {
          tabExtensions: [addition({ id: "admin-tab", label: "Admin" })],
        },
      },
    };
    const result = aggregateUiContributionsForConfig({
      config,
      pluginSources: [bundledPlugin("clawg-ui", [addition({ id: "copilot" })])],
    });
    expect(result.contributions.map((c) => c.id)).toEqual(["copilot", "admin-tab"]);
    expect(result.contributions[0]?.source).toEqual({ kind: "plugin", pluginId: "clawg-ui" });
    expect(result.contributions[1]?.source).toEqual({ kind: "config" });
  });

  it("passes tabExtensionAllowedOrigins through to the aggregator", () => {
    const config: OpenClawConfig = {
      gateway: {
        controlUi: {
          tabExtensionAllowedOrigins: ["https://extensions.example.com"],
        },
      },
    };
    const result = aggregateUiContributionsForConfig({
      config,
      pluginSources: [
        bundledPlugin("x", [addition({ url: "https://extensions.example.com/mount.js" })]),
      ],
    });
    expect(result.warnings).toEqual([]);
    expect(result.contributions).toHaveLength(1);
  });
});

function slot(overrides: Partial<UiSlotContribution> = {}): UiSlotContribution {
  return {
    id: "copilot-surface",
    slot: "chat.surface",
    kind: "module",
    url: "/v1/clawg-ui/ui/mount.js",
    ...overrides,
  };
}

describe("aggregateUiSlotContributions", () => {
  it("accepts a same-origin slot contribution", () => {
    const result = aggregateUiSlotContributions({
      configContributions: [slot()],
    });
    expect(result.warnings).toEqual([]);
    expect(result.contributions).toHaveLength(1);
    expect(result.contributions[0]?.slot).toBe("chat.surface");
    expect(result.contributions[0]?.source).toEqual({ kind: "config" });
  });

  it("tags plugin contributions with their pluginId", () => {
    const result = aggregateUiSlotContributions({
      pluginContributions: [{ pluginId: "clawg-ui", slots: [slot()] }],
    });
    expect(result.contributions[0]?.source).toEqual({ kind: "plugin", pluginId: "clawg-ui" });
  });

  it("rejects unknown slot ids", () => {
    const result = aggregateUiSlotContributions({
      configContributions: [slot({ slot: "chat.header" as never })],
    });
    expect(result.contributions).toEqual([]);
    expect(result.warnings[0]?.code).toBe("invalid-slot");
  });

  it("drops disabled entries with a warning", () => {
    const result = aggregateUiSlotContributions({
      configContributions: [slot({ disabled: true })],
    });
    expect(result.contributions).toEqual([]);
    expect(result.warnings[0]?.code).toBe("disabled");
  });

  it("only allows one contribution per slot id; warns on the second", () => {
    const result = aggregateUiSlotContributions({
      configContributions: [slot(), slot({ id: "second", url: "/v1/other/mount.js" })],
    });
    expect(result.contributions).toHaveLength(1);
    expect(result.contributions[0]?.id).toBe("copilot-surface");
    expect(result.warnings[0]?.code).toBe("duplicate-slot");
  });

  it("config shadows plugin on same id and releases the plugin's slot claim", () => {
    const result = aggregateUiSlotContributions({
      pluginContributions: [{ pluginId: "clawg-ui", slots: [slot()] }],
      configContributions: [slot({ url: "/v1/admin-override/mount.js" })],
    });
    expect(result.contributions).toHaveLength(1);
    expect(result.contributions[0]?.url).toBe("/v1/admin-override/mount.js");
    expect(result.contributions[0]?.source).toEqual({ kind: "config" });
    expect(result.warnings.map((w) => w.code)).toContain("duplicate-id");
    // No duplicate-slot warning — the plugin entry is cleanly replaced.
    expect(result.warnings.map((w) => w.code)).not.toContain("duplicate-slot");
  });

  it("rejects cross-origin urls that are not in the allowlist", () => {
    const result = aggregateUiSlotContributions({
      configContributions: [slot({ url: "https://evil.example.com/mount.js" })],
      allowedCrossOrigins: ["https://extensions.example.com"],
    });
    expect(result.contributions).toEqual([]);
    expect(result.warnings[0]?.code).toBe("cross-origin-blocked");
  });

  it("allows allowlisted cross-origin urls", () => {
    const result = aggregateUiSlotContributions({
      configContributions: [slot({ url: "https://extensions.example.com/mount.js" })],
      allowedCrossOrigins: ["https://extensions.example.com"],
    });
    expect(result.warnings).toEqual([]);
    expect(result.contributions).toHaveLength(1);
  });
});

describe("aggregateUiSlotContributionsForConfig", () => {
  function bundledSlotPlugin(
    id: string,
    uiSlots: UiSlotContribution[],
    overrides: Partial<PluginUiSlotSource> = {},
  ): PluginUiSlotSource {
    return { id, origin: "bundled", enabledByDefault: true, uiSlots, ...overrides };
  }

  it("collects slots from enabled bundled plugins", () => {
    const result = aggregateUiSlotContributionsForConfig({
      config: {},
      pluginSources: [bundledSlotPlugin("clawg-ui", [slot()])],
    });
    expect(result.warnings).toEqual([]);
    expect(result.contributions).toHaveLength(1);
  });

  it("filters out plugins disabled in config", () => {
    const config: OpenClawConfig = {
      plugins: { entries: { "clawg-ui": { enabled: false } } },
    };
    const result = aggregateUiSlotContributionsForConfig({
      config,
      pluginSources: [bundledSlotPlugin("clawg-ui", [slot()])],
    });
    expect(result.contributions).toEqual([]);
  });

  it("merges plugin slots with admin-declared slotExtensions", () => {
    const config: OpenClawConfig = {
      gateway: {
        controlUi: {
          slotExtensions: [slot({ id: "admin-surface", url: "/v1/admin/mount.js" })],
        },
      },
    };
    const result = aggregateUiSlotContributionsForConfig({
      config,
      pluginSources: [
        bundledSlotPlugin("clawg-ui", [slot({ id: "clawg-surface", url: "/v1/clawg/mount.js" })]),
      ],
    });
    // Plugin takes the slot first, admin entry warns on duplicate-slot.
    expect(result.contributions).toHaveLength(1);
    expect(result.contributions[0]?.id).toBe("clawg-surface");
    expect(result.warnings.map((w) => w.code)).toContain("duplicate-slot");
  });
});
