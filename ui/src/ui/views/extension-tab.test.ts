import { afterEach, describe, expect, it, vi } from "vitest";
import type { ExtensionTabContext, ExtensionTabProps } from "./extension-tab.ts";
import { buildExtensionTabContext, unmountExtensionTab } from "./extension-tab.ts";

describe("buildExtensionTabContext", () => {
  it("constructs a context with theme, locale, and reload nonce", () => {
    const ctx = buildExtensionTabContext({
      gatewayUrl: "ws://gw",
      authToken: "tok",
      sessionKey: "session-123",
      basePath: "/openclaw",
      themeMode: "dark",
      themeResolved: "dark",
      reloadNonce: 7,
    });
    expect(ctx.gatewayUrl).toBe("ws://gw");
    expect(ctx.authToken).toBe("tok");
    expect(ctx.sessionKey).toBe("session-123");
    expect(ctx.basePath).toBe("/openclaw");
    expect(ctx.theme).toEqual({ mode: "dark", resolved: "dark" });
    expect(ctx.reloadNonce).toBe(7);
    expect(typeof ctx.i18n.locale).toBe("string");
    expect(typeof ctx.i18n.t).toBe("function");
  });
});

describe("extension-tab module mount lifecycle", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function makeContribution(overrides = {}) {
    return {
      id: "test-tab",
      group: "chat" as const,
      kind: "module" as const,
      url: "/x/test.js",
      label: "Test",
      source: { kind: "plugin" as const, pluginId: "tester" },
      ...overrides,
    };
  }

  function makeCtx(overrides: Partial<ExtensionTabContext> = {}): ExtensionTabContext {
    return {
      gatewayUrl: "ws://gw",
      authToken: "tok",
      sessionKey: "s",
      basePath: "",
      theme: { mode: "light", resolved: "light" },
      i18n: { locale: "en", t: (k) => k },
      reloadNonce: 0,
      ...overrides,
    };
  }

  async function mountInto(container: HTMLElement, props: ExtensionTabProps): Promise<void> {
    const { mountModuleInto } = await import("./extension-tab.ts");
    await mountModuleInto(container, props);
  }

  it("calls the module's mount(container, ctx) with the right args", async () => {
    const mount = vi.fn();
    const loader = vi.fn(async () => ({ mount }));
    const container = document.createElement("div");
    await mountInto(container, {
      contribution: makeContribution(),
      ctx: makeCtx(),
      moduleLoader: loader,
    });
    expect(loader).toHaveBeenCalledWith("/x/test.js");
    expect(mount).toHaveBeenCalledTimes(1);
    const [el, ctx] = mount.mock.calls[0];
    expect(el).toBe(container);
    expect((ctx as ExtensionTabContext).authToken).toBe("tok");
  });

  it("honors moduleExportName when the contribution overrides the default", async () => {
    const customMount = vi.fn();
    const loader = vi.fn(async () => ({ customMount }));
    const container = document.createElement("div");
    await mountInto(container, {
      contribution: makeContribution({ moduleExportName: "customMount" }),
      ctx: makeCtx(),
      moduleLoader: loader,
    });
    expect(customMount).toHaveBeenCalledTimes(1);
  });

  it("renders a visible error when the module has no mount export", async () => {
    const loader = vi.fn(async () => ({}));
    const container = document.createElement("div");
    await mountInto(container, {
      contribution: makeContribution(),
      ctx: makeCtx(),
      moduleLoader: loader,
    });
    expect(container.textContent).toContain("does not export a `mount` function");
  });

  it("renders an error when the module fails to load", async () => {
    const loader = vi.fn(async () => {
      throw new Error("network boom");
    });
    const container = document.createElement("div");
    vi.spyOn(console, "error").mockImplementation(() => {});
    await mountInto(container, {
      contribution: makeContribution(),
      ctx: makeCtx(),
      moduleLoader: loader,
    });
    expect(container.textContent).toContain("network boom");
  });

  it("unmountExtensionTab calls the cleanup returned by mount and drops children", async () => {
    const cleanup = vi.fn();
    const mount = vi.fn(() => cleanup);
    const loader = vi.fn(async () => ({ mount }));
    const container = document.createElement("div");
    // Anchor something to confirm it gets cleared.
    container.appendChild(document.createElement("span"));
    await mountInto(container, {
      contribution: makeContribution(),
      ctx: makeCtx(),
      moduleLoader: loader,
    });
    unmountExtensionTab(container);
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(container.children.length).toBe(0);
  });

  it("remounts when the reload nonce changes", async () => {
    const mount = vi.fn(() => undefined);
    const loader = vi.fn(async () => ({ mount }));
    const container = document.createElement("div");
    await mountInto(container, {
      contribution: makeContribution(),
      ctx: makeCtx({ reloadNonce: 1 }),
      moduleLoader: loader,
    });
    await mountInto(container, {
      contribution: makeContribution(),
      ctx: makeCtx({ reloadNonce: 2 }),
      moduleLoader: loader,
    });
    expect(mount).toHaveBeenCalledTimes(2);
  });

  it("skips remount when props and reload nonce are unchanged", async () => {
    const mount = vi.fn(() => undefined);
    const loader = vi.fn(async () => ({ mount }));
    const container = document.createElement("div");
    const props = {
      contribution: makeContribution(),
      ctx: makeCtx(),
      moduleLoader: loader,
    };
    await mountInto(container, props);
    await mountInto(container, props);
    expect(mount).toHaveBeenCalledTimes(1);
  });
});
