import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadPluginManifest } from "./manifest.js";
import { cleanupTrackedTempDirs, makeTrackedTempDir } from "./test-helpers/fs-fixtures.js";

const tempDirs: string[] = [];

function makeTempDir() {
  return makeTrackedTempDir("openclaw-manifest-ui-tabs", tempDirs);
}

afterEach(() => {
  cleanupTrackedTempDirs(tempDirs);
});

function writeManifest(raw: unknown): string {
  const dir = makeTempDir();
  fs.writeFileSync(path.join(dir, "openclaw.plugin.json"), JSON.stringify(raw, null, 2), "utf-8");
  return dir;
}

describe("loadPluginManifest uiTabs", () => {
  it("leaves uiTabs undefined when the field is absent", () => {
    const dir = writeManifest({ id: "demo", configSchema: { type: "object" } });
    const result = loadPluginManifest(dir, false);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.uiTabs).toBeUndefined();
    }
  });

  it("parses a well-formed module-kind uiTabs entry", () => {
    const dir = writeManifest({
      id: "clawg-ui",
      configSchema: { type: "object" },
      uiTabs: [
        {
          id: "copilot",
          group: "chat",
          kind: "module",
          url: "/v1/clawg-ui/ui/mount.js",
          labelI18nKey: "clawgUi.tabs.copilot",
          translations: { en: { "clawgUi.tabs.copilot": "Copilot" } },
        },
      ],
    });
    const result = loadPluginManifest(dir, false);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.uiTabs).toHaveLength(1);
      expect(result.manifest.uiTabs?.[0]?.id).toBe("copilot");
      expect(result.manifest.uiTabs?.[0]?.kind).toBe("module");
    }
  });

  it("parses a replacement uiTabs entry", () => {
    const dir = writeManifest({
      id: "clawg-ui",
      configSchema: { type: "object" },
      uiTabs: [
        {
          id: "copilot-chat",
          replaces: "chat",
          kind: "module",
          url: "/v1/clawg-ui/ui/mount.js",
        },
      ],
    });
    const result = loadPluginManifest(dir, false);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.uiTabs?.[0]?.replaces).toBe("chat");
    }
  });

  it("drops entries without an id", () => {
    const dir = writeManifest({
      id: "demo",
      configSchema: { type: "object" },
      uiTabs: [
        { kind: "module", url: "/x" },
        { id: "ok", kind: "iframe", url: "/y" },
      ],
    });
    const result = loadPluginManifest(dir, false);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.uiTabs).toHaveLength(1);
      expect(result.manifest.uiTabs?.[0]?.id).toBe("ok");
    }
  });

  it("drops entries with unknown kind", () => {
    const dir = writeManifest({
      id: "demo",
      configSchema: { type: "object" },
      uiTabs: [{ id: "bad", kind: "webcomponent", url: "/x" }],
    });
    const result = loadPluginManifest(dir, false);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.uiTabs).toBeUndefined();
    }
  });

  it("drops entries without a url", () => {
    const dir = writeManifest({
      id: "demo",
      configSchema: { type: "object" },
      uiTabs: [{ id: "bad", kind: "module" }],
    });
    const result = loadPluginManifest(dir, false);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.uiTabs).toBeUndefined();
    }
  });

  it("normalizes the array to undefined when all entries are dropped", () => {
    const dir = writeManifest({
      id: "demo",
      configSchema: { type: "object" },
      uiTabs: [{ id: "bad", kind: "garbage", url: "/x" }],
    });
    const result = loadPluginManifest(dir, false);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.uiTabs).toBeUndefined();
    }
  });

  it("ignores a non-array uiTabs value", () => {
    const dir = writeManifest({
      id: "demo",
      configSchema: { type: "object" },
      uiTabs: "not an array",
    });
    const result = loadPluginManifest(dir, false);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.uiTabs).toBeUndefined();
    }
  });

  it("preserves optional fields in normalized entries", () => {
    const dir = writeManifest({
      id: "demo",
      configSchema: { type: "object" },
      uiTabs: [
        {
          id: "copilot",
          group: "chat",
          anchor: { after: "chat" },
          order: 10,
          kind: "module",
          url: "/v1/demo/mount.js",
          icon: "messageSquare",
          moduleExportName: "mount",
          labelI18nKey: "demo.copilot",
          subtitleI18nKey: "demo.copilot.sub",
          translations: {
            en: { "demo.copilot": "Copilot", "demo.copilot.sub": "AG-UI chat" },
          },
        },
      ],
    });
    const result = loadPluginManifest(dir, false);
    expect(result.ok).toBe(true);
    if (result.ok) {
      const entry = result.manifest.uiTabs?.[0];
      expect(entry?.anchor).toEqual({ after: "chat" });
      expect(entry?.order).toBe(10);
      expect(entry?.moduleExportName).toBe("mount");
      expect(entry?.translations?.en?.["demo.copilot"]).toBe("Copilot");
    }
  });
});
