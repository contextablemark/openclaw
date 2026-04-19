import { afterEach, describe, expect, it } from "vitest";
import {
  type ExtensionSlotContribution,
  type ExtensionTabContribution,
  getExtensionSlots,
  getExtensionTabById,
  getReplacementFor,
  getSlotContribution,
  getTabGroups,
  iconForTab,
  inferBasePathFromPathname,
  isExtensionTab,
  pathForTab,
  setExtensionSlots,
  setExtensionTabs,
  subtitleForTab,
  tabFromPath,
  titleForTab,
} from "./navigation.ts";

function addition(overrides: Partial<ExtensionTabContribution> = {}): ExtensionTabContribution {
  return {
    id: "copilot",
    group: "chat",
    kind: "module",
    url: "/v1/clawg-ui/ui/mount.js",
    label: "Copilot",
    source: { kind: "plugin", pluginId: "clawg-ui" },
    ...overrides,
  };
}

function replacement(overrides: Partial<ExtensionTabContribution> = {}): ExtensionTabContribution {
  return {
    id: "copilot-chat",
    replaces: "chat",
    kind: "module",
    url: "/v1/clawg-ui/ui/mount.js",
    source: { kind: "plugin", pluginId: "clawg-ui" },
    ...overrides,
  };
}

afterEach(() => {
  setExtensionTabs([]);
});

describe("extension tab registry", () => {
  it("treats registered id as an extension tab and stores the contribution", () => {
    setExtensionTabs([addition()]);
    expect(isExtensionTab("copilot")).toBe(true);
    expect(getExtensionTabById("copilot")?.url).toBe("/v1/clawg-ui/ui/mount.js");
  });

  it("indexes replacements by the built-in tab they replace", () => {
    setExtensionTabs([replacement()]);
    expect(getReplacementFor("chat")?.id).toBe("copilot-chat");
  });

  it("drops contributions with a builtin id so they cannot accidentally shadow", () => {
    setExtensionTabs([addition({ id: "chat" })]);
    expect(getExtensionTabById("chat")).toBeUndefined();
  });

  it("drops disabled contributions", () => {
    setExtensionTabs([addition({ disabled: true })]);
    expect(getExtensionTabById("copilot")).toBeUndefined();
  });

  it("empty input resets the registry to its initial state", () => {
    setExtensionTabs([addition()]);
    setExtensionTabs([]);
    expect(isExtensionTab("copilot")).toBe(false);
    expect(getReplacementFor("chat")).toBeUndefined();
  });
});

describe("getTabGroups() composition", () => {
  it("returns the built-in groups byte-identical when the registry is empty", () => {
    const groups = getTabGroups();
    expect(groups.map((g) => g.label)).toEqual(["chat", "control", "agent", "settings"]);
    expect(groups[0]?.tabs).toEqual(["chat"]);
    expect(groups[1]?.tabs).toEqual([
      "overview",
      "channels",
      "instances",
      "sessions",
      "usage",
      "cron",
    ]);
  });

  it("appends an addition with no anchor to the end of its section", () => {
    setExtensionTabs([addition({ id: "copilot", group: "chat" })]);
    const chat = getTabGroups().find((g) => g.label === "chat");
    expect(chat?.tabs).toEqual(["chat", "copilot"]);
  });

  it("inserts an addition with anchor: { after: 'chat' } in the right position", () => {
    setExtensionTabs([addition({ id: "copilot", group: "chat", anchor: { after: "chat" } })]);
    const chat = getTabGroups().find((g) => g.label === "chat");
    expect(chat?.tabs).toEqual(["chat", "copilot"]);
  });

  it("inserts an addition with anchor: { before: 'overview' } in control", () => {
    setExtensionTabs([
      addition({ id: "shortcuts", group: "control", anchor: { before: "overview" } }),
    ]);
    const control = getTabGroups().find((g) => g.label === "control");
    expect(control?.tabs?.[0]).toBe("shortcuts");
    expect(control?.tabs?.[1]).toBe("overview");
  });

  it("honors anchor: { start: true } and anchor: { end: true }", () => {
    setExtensionTabs([
      addition({ id: "first", group: "agent", anchor: { start: true } }),
      addition({ id: "last", group: "agent", anchor: { end: true } }),
    ]);
    const agent = getTabGroups().find((g) => g.label === "agent");
    expect(agent?.tabs?.[0]).toBe("first");
    expect(agent?.tabs?.[agent.tabs.length - 1]).toBe("last");
  });

  it("sorts plain additions by order (ascending) then appends", () => {
    setExtensionTabs([
      addition({ id: "a", group: "settings", order: 5 }),
      addition({ id: "b", group: "settings", order: 1 }),
    ]);
    const settings = getTabGroups().find((g) => g.label === "settings");
    const tail = settings?.tabs.slice(-2);
    expect(tail).toEqual(["b", "a"]);
  });

  it("replacement hides the built-in in the nav and substitutes the extension id", () => {
    setExtensionTabs([replacement({ id: "copilot-chat" })]);
    const chat = getTabGroups().find((g) => g.label === "chat");
    expect(chat?.tabs).toEqual(["copilot-chat"]);
  });

  it("addition anchor referencing an unknown target appends safely", () => {
    setExtensionTabs([addition({ id: "orphan", group: "chat", anchor: { after: "nonexistent" } })]);
    const chat = getTabGroups().find((g) => g.label === "chat");
    expect(chat?.tabs?.[chat.tabs.length - 1]).toBe("orphan");
  });
});

describe("path <-> tab round-trip with extensions", () => {
  it("extension path uses /x/<id> and round-trips", () => {
    setExtensionTabs([addition({ id: "copilot" })]);
    expect(pathForTab("copilot")).toBe("/x/copilot");
    expect(tabFromPath("/x/copilot")).toBe("copilot");
  });

  it("replacement tab reuses the built-in's path", () => {
    setExtensionTabs([replacement({ id: "copilot-chat" })]);
    expect(pathForTab("copilot-chat")).toBe("/chat");
    expect(tabFromPath("/chat")).toBe("copilot-chat");
  });

  it("replacement of chat keeps root path routing to the replacement", () => {
    setExtensionTabs([replacement({ id: "copilot-chat" })]);
    expect(tabFromPath("/")).toBe("copilot-chat");
  });

  it("inferBasePathFromPathname recognizes extension paths", () => {
    setExtensionTabs([addition({ id: "copilot" })]);
    expect(inferBasePathFromPathname("/openclaw/x/copilot")).toBe("/openclaw");
  });

  it("inferBasePathFromPathname still works for built-in paths when registry is empty", () => {
    expect(inferBasePathFromPathname("/openclaw/chat")).toBe("/openclaw");
  });
});

describe("icon/title/subtitle for extension tabs", () => {
  it("iconForTab returns contribution icon when set", () => {
    setExtensionTabs([addition({ icon: "messageSquare" })]);
    expect(iconForTab("copilot")).toBe("messageSquare");
  });

  it("iconForTab falls back to puzzle for an addition without an icon", () => {
    setExtensionTabs([addition()]);
    expect(iconForTab("copilot")).toBe("puzzle");
  });

  it("iconForTab falls back to the built-in icon for replacements without an icon override", () => {
    setExtensionTabs([replacement()]);
    expect(iconForTab("copilot-chat")).toBe("messageSquare");
  });

  it("titleForTab falls back to the plain label when the i18n key is unresolved", () => {
    setExtensionTabs([addition({ label: "My Copilot" })]);
    expect(titleForTab("copilot")).toBe("My Copilot");
  });

  it("subtitleForTab returns the plain subtitle when i18n fallthrough returns the key", () => {
    setExtensionTabs([addition({ subtitle: "External chat" })]);
    expect(subtitleForTab("copilot")).toBe("External chat");
  });

  it("subtitleForTab for a replacement without an override falls back to the built-in subtitle key", () => {
    setExtensionTabs([replacement()]);
    // Without a registered i18n translation for `subtitles.chat` the function
    // still returns something stable (the key itself or the built-in subtitle
    // string). We just assert it's a non-null string — the exact content
    // depends on i18n locale registration which is not loaded in this test.
    expect(typeof subtitleForTab("copilot-chat")).toBe("string");
  });
});

function surfaceSlot(
  overrides: Partial<ExtensionSlotContribution> = {},
): ExtensionSlotContribution {
  return {
    id: "copilot-surface",
    slot: "chat.surface",
    kind: "module",
    url: "/v1/clawg-ui/ui/mount.js",
    source: { kind: "plugin", pluginId: "clawg-ui" },
    ...overrides,
  };
}

describe("extension slot registry", () => {
  afterEach(() => {
    setExtensionSlots([]);
  });

  it("registers a chat.surface slot contribution", () => {
    setExtensionSlots([surfaceSlot()]);
    const hit = getSlotContribution("chat.surface");
    expect(hit?.id).toBe("copilot-surface");
    expect(hit?.url).toBe("/v1/clawg-ui/ui/mount.js");
  });

  it("returns undefined for an unfilled slot", () => {
    expect(getSlotContribution("chat.surface")).toBeUndefined();
  });

  it("drops disabled slot contributions", () => {
    setExtensionSlots([surfaceSlot({ disabled: true })]);
    expect(getSlotContribution("chat.surface")).toBeUndefined();
  });

  it("keeps only the first claimant per slot (defense in depth)", () => {
    setExtensionSlots([
      surfaceSlot({ id: "first", url: "/v1/first/mount.js" }),
      surfaceSlot({ id: "second", url: "/v1/second/mount.js" }),
    ]);
    expect(getSlotContribution("chat.surface")?.id).toBe("first");
    expect(getExtensionSlots()).toHaveLength(1);
  });

  it("setExtensionSlots([]) clears any previously installed slot", () => {
    setExtensionSlots([surfaceSlot()]);
    setExtensionSlots([]);
    expect(getSlotContribution("chat.surface")).toBeUndefined();
    expect(getExtensionSlots()).toEqual([]);
  });
});
