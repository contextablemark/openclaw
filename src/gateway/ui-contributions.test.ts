import { describe, expect, it } from "vitest";
import type { UiTabContribution } from "../config/types.ui-contributions.js";
import { aggregateUiContributions } from "./ui-contributions.js";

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
});
