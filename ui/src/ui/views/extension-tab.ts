import { html, nothing, type TemplateResult } from "lit";
import { ref } from "lit/directives/ref.js";
import { i18n } from "../../i18n/index.ts";
import type { ExtensionSlotContribution, ExtensionTabContribution } from "../navigation.ts";

/**
 * Minimum shape the extension-tab renderer needs from a contribution — the
 * intersection of `ExtensionTabContribution` and `ExtensionSlotContribution`.
 * Exposed separately so the slot path can reuse the same mount machinery
 * without artificially narrowing the slot type to look like a tab.
 */
export type ExtensionMountableContribution = ExtensionTabContribution | ExtensionSlotContribution;

/**
 * Container + ctx passed to a `kind: "module"` extension's `mount` entry.
 * Kept deliberately small; Session 4 (CopilotKit consumer) can ride on top
 * of this contract without us re-shipping the UI host.
 */
export type ExtensionTabContext = {
  gatewayUrl: string;
  authToken: string;
  sessionKey: string;
  basePath: string;
  theme: { mode: "light" | "dark"; resolved: "light" | "dark" };
  i18n: { locale: string; t: (key: string) => string };
  /** Called when the parent wants the extension to refresh (tab re-click). */
  reloadNonce: number;
};

export type ExtensionMountFn = (
  container: HTMLElement,
  ctx: ExtensionTabContext,
) => void | (() => void) | Promise<void | (() => void)>;

export type ExtensionModuleNamespace = Record<string, unknown>;

export type ExtensionTabProps = {
  contribution: ExtensionMountableContribution;
  ctx: ExtensionTabContext;
  /**
   * Hook used by tests to inject a stub module loader. Production code lets
   * this default to `import(url)` which lands at the plugin-served asset.
   */
  moduleLoader?: (url: string) => Promise<ExtensionModuleNamespace>;
};

const DEFAULT_IFRAME_SANDBOX = "allow-scripts allow-forms";
const DEFAULT_MODULE_EXPORT = "mount";

const mountedModules = new WeakMap<
  HTMLElement,
  { cleanup: (() => void) | undefined; contributionId: string; nonce: number }
>();

export function renderExtensionTab(props: ExtensionTabProps): TemplateResult {
  const { contribution } = props;
  if (contribution.kind === "iframe") {
    return renderIframeTab(props);
  }
  return renderModuleTab(props);
}

function renderIframeTab(props: ExtensionTabProps): TemplateResult {
  const { contribution } = props;
  const sandbox = contribution.iframeSandbox ?? DEFAULT_IFRAME_SANDBOX;
  return html`
    <iframe
      class="extension-tab-iframe"
      data-extension-tab-id=${contribution.id}
      src=${contribution.url}
      sandbox=${sandbox}
      title=${("label" in contribution && contribution.label) || contribution.id}
      ${ref((el) => attachIframePostMessageBridge(el, props))}
    ></iframe>
  `;
}

function renderModuleTab(props: ExtensionTabProps): TemplateResult {
  return html`
    <div
      class="extension-tab-module"
      data-extension-tab-id=${props.contribution.id}
      ${ref((el) => mountModuleInto(el, props))}
    ></div>
  `;
}

// ---------------------------------------------------------------------------
// Module-kind mount lifecycle
// ---------------------------------------------------------------------------

/**
 * Exported for unit tests. Production code reaches it indirectly through the
 * Lit `ref(...)` binding in `renderModuleTab`.
 */
export async function mountModuleInto(
  element: Element | undefined,
  props: ExtensionTabProps,
): Promise<void> {
  if (!(element instanceof HTMLElement)) {
    return;
  }
  const current = mountedModules.get(element);
  if (
    current &&
    current.contributionId === props.contribution.id &&
    current.nonce === props.ctx.reloadNonce
  ) {
    // Already mounted with the same contribution and reload nonce — no-op.
    return;
  }
  if (current?.cleanup) {
    try {
      current.cleanup();
    } catch (err) {
      console.warn(
        `[extension-tab] cleanup threw for ${current.contributionId}`,
        err instanceof Error ? err.message : err,
      );
    }
  }
  element.replaceChildren();
  mountedModules.set(element, {
    cleanup: undefined,
    contributionId: props.contribution.id,
    nonce: props.ctx.reloadNonce,
  });

  const loader = props.moduleLoader ?? defaultModuleLoader;
  let mod: ExtensionModuleNamespace;
  try {
    mod = await loader(props.contribution.url);
  } catch (err) {
    renderModuleError(element, props.contribution, err);
    return;
  }
  const exportName = props.contribution.moduleExportName ?? DEFAULT_MODULE_EXPORT;
  const mount = mod[exportName];
  if (typeof mount !== "function") {
    renderModuleError(
      element,
      props.contribution,
      new Error(`module ${props.contribution.url} does not export a \`${exportName}\` function`),
    );
    return;
  }
  let cleanup: (() => void) | undefined;
  try {
    const result = await (mount as ExtensionMountFn)(element, props.ctx);
    cleanup = typeof result === "function" ? result : undefined;
  } catch (err) {
    renderModuleError(element, props.contribution, err);
    return;
  }
  // Guard against races where the tab was swapped before the async mount
  // resolved: if the registry has moved on, call the cleanup immediately.
  const latest = mountedModules.get(element);
  if (
    !latest ||
    latest.contributionId !== props.contribution.id ||
    latest.nonce !== props.ctx.reloadNonce
  ) {
    try {
      cleanup?.();
    } catch {
      // ignore
    }
    return;
  }
  mountedModules.set(element, {
    cleanup,
    contributionId: props.contribution.id,
    nonce: props.ctx.reloadNonce,
  });
}

function defaultModuleLoader(url: string): Promise<ExtensionModuleNamespace> {
  // `@vite-ignore` keeps the build from trying to statically resolve the URL.
  return import(/* @vite-ignore */ url) as Promise<ExtensionModuleNamespace>;
}

function renderModuleError(
  element: HTMLElement,
  contribution: ExtensionTabContribution,
  err: unknown,
) {
  const message = err instanceof Error ? err.message : String(err);
  element.replaceChildren();
  const wrap = element.ownerDocument.createElement("div");
  wrap.className = "extension-tab-error";
  wrap.textContent = `Failed to load extension "${contribution.id}": ${message}`;
  element.appendChild(wrap);
  console.error(`[extension-tab] ${contribution.id} load error`, err);
}

/**
 * Invoked by the host when a tab is no longer visible — unmounts the module
 * and drops any cleanup registration. Iframe-kind tabs unmount themselves
 * when Lit removes the element from the DOM, so no explicit handling is
 * needed there.
 */
export function unmountExtensionTab(element: HTMLElement | null | undefined): void {
  if (!element) {
    return;
  }
  const entry = mountedModules.get(element);
  if (!entry) {
    return;
  }
  try {
    entry.cleanup?.();
  } catch (err) {
    console.warn(
      `[extension-tab] cleanup threw for ${entry.contributionId}`,
      err instanceof Error ? err.message : err,
    );
  }
  mountedModules.delete(element);
  element.replaceChildren();
}

// ---------------------------------------------------------------------------
// Iframe-kind postMessage handshake
// ---------------------------------------------------------------------------

type IframeBridgeMessage =
  | { type: "openclaw:ready" }
  | { type: "openclaw:request-token" }
  | { type: "openclaw:navigate"; path: string };

type BridgeListener = (event: MessageEvent) => void;

const iframeBridges = new WeakMap<HTMLIFrameElement, BridgeListener>();

function attachIframePostMessageBridge(
  element: Element | undefined,
  props: ExtensionTabProps,
): void {
  if (!(element instanceof HTMLIFrameElement)) {
    return;
  }
  // Drop any prior listener registered for the same element (Lit may re-bind
  // the ref across renders). We reattach with the current props closure so
  // ctx changes (theme / token / nonce) are picked up.
  const existing = iframeBridges.get(element);
  const isReattach = existing !== undefined;
  if (existing) {
    window.removeEventListener("message", existing);
    iframeBridges.delete(element);
  }

  const listener: BridgeListener = (event) => {
    // Strict identity check: only trust messages from this iframe's window.
    if (event.source !== element.contentWindow) {
      return;
    }
    const msg = event.data as IframeBridgeMessage | undefined;
    if (!msg || typeof (msg as { type?: unknown }).type !== "string") {
      return;
    }
    switch (msg.type) {
      case "openclaw:ready":
      case "openclaw:request-token":
        sendContextToIframe(element, props.ctx);
        return;
      case "openclaw:navigate":
        // Future: allow the iframe to request navigation in the host. v1
        // intentionally ignores this to avoid complicating the sandbox story.
        return;
      default:
        return;
    }
  };
  window.addEventListener("message", listener);
  iframeBridges.set(element, listener);

  // If Lit re-bound the ref (same iframe element, new props), the iframe
  // already ran its initial `openclaw:ready` handshake during mount — it has
  // no reason to ping us again, so we must proactively push the updated ctx.
  // This covers session switches, theme toggles, token refreshes, and
  // reloadNonce bumps. On first attach we skip this — the iframe's mount-time
  // `openclaw:ready` (or its retry ping) will drive the initial delivery.
  if (isReattach) {
    sendContextToIframe(element, props.ctx);
  }

  // Tear the listener down when the iframe leaves the DOM. We piggy-back on
  // the element's connectedCallback lifecycle via a MutationObserver on the
  // document body so Lit's own disconnect semantics don't leak listeners.
  const doc = element.ownerDocument;
  const body = doc?.body;
  if (body && typeof MutationObserver !== "undefined") {
    const observer = new MutationObserver(() => {
      if (!element.isConnected) {
        window.removeEventListener("message", listener);
        iframeBridges.delete(element);
        observer.disconnect();
      }
    });
    observer.observe(body, { childList: true, subtree: true });
  }
}

function sendContextToIframe(iframe: HTMLIFrameElement, ctx: ExtensionTabContext): void {
  const cw = iframe.contentWindow;
  if (!cw) {
    return;
  }
  // Sandboxed iframes without allow-same-origin have an opaque origin and
  // cannot be addressed by origin string; use "*" and rely on the event.source
  // identity check on the receiving end to verify the message comes from the
  // expected parent.
  cw.postMessage({ type: "openclaw:context", ctx: normalizeCtxForPostMessage(ctx) }, "*");
}

function normalizeCtxForPostMessage(ctx: ExtensionTabContext) {
  // Strip the `i18n.t` function — postMessage can't clone functions, and the
  // iframe has its own i18n runtime anyway. We keep the locale string so the
  // iframe can pick the matching locale bundle.
  return {
    gatewayUrl: ctx.gatewayUrl,
    authToken: ctx.authToken,
    sessionKey: ctx.sessionKey,
    basePath: ctx.basePath,
    theme: ctx.theme,
    locale: ctx.i18n.locale,
    reloadNonce: ctx.reloadNonce,
  };
}

// ---------------------------------------------------------------------------
// Stateless helper for building the ctx from the app view state
// ---------------------------------------------------------------------------

export function buildExtensionTabContext(host: {
  gatewayUrl: string;
  authToken: string;
  sessionKey: string;
  basePath: string;
  themeMode: "light" | "dark";
  themeResolved: "light" | "dark";
  reloadNonce: number;
}): ExtensionTabContext {
  return {
    gatewayUrl: host.gatewayUrl,
    authToken: host.authToken,
    sessionKey: host.sessionKey,
    basePath: host.basePath,
    theme: { mode: host.themeMode, resolved: host.themeResolved },
    i18n: {
      locale: i18n.getLocale(),
      t: (key: string) => i18n.t(key),
    },
    reloadNonce: host.reloadNonce,
  };
}

// Re-export `nothing` so host code that imports from this module in a
// `state.tab === "foo" ? renderExtensionTab(...) : nothing` pattern doesn't
// also need a direct `lit` import.
export { nothing };
