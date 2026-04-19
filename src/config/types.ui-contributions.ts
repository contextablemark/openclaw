/**
 * Shared types for contributed top-level tabs in the Control UI.
 *
 * A `UiTabContribution` is a manifest- or config-declared tab that appears in
 * the Control UI sidebar as a peer of the built-in tabs (chat, config, …).
 * Contributions can be additions (new tabs with a nav section + anchor) or
 * replacements that override a built-in (used to e.g. swap the built-in chat
 * for a CopilotKit chat backed by an AG-UI plugin). See
 * docs/plugins/ui-tabs.md (TODO, added with the first consumer) and the
 * `UI tab extensions` RFC for the full design.
 */

/** The four top-level nav sections in the Control UI sidebar. */
export type UiTabNavSection = "chat" | "control" | "agent" | "settings";

/**
 * Canonical built-in Tab ids the Control UI ships with.
 *
 * The list is duplicated here (rather than imported from `ui/src/ui/navigation`)
 * to keep `src/config/**` independent of the Control UI build. Add new ids here
 * when the built-in tab set changes; the contract-test in `ui-contributions.test.ts`
 * asserts that this list stays aligned with the UI's `BuiltinTab` union once the
 * UI side of the RFC lands.
 */
export const UI_BUILTIN_TAB_IDS = [
  "chat",
  "config",
  "overview",
  "channels",
  "instances",
  "sessions",
  "usage",
  "cron",
  "skills",
  "nodes",
  "communications",
  "appearance",
  "automation",
  "infrastructure",
  "aiAgents",
  "agents",
  "debug",
  "logs",
  "dreams",
] as const;

export type UiBuiltinTabId = (typeof UI_BUILTIN_TAB_IDS)[number];

export type UiTabAnchor = { after: string } | { before: string } | { start: true } | { end: true };

/** Transport used to render the tab content. */
export type UiTabKind = "module" | "iframe";

export type UiTabContribution = {
  /**
   * Stable id unique across all contributions; must not equal a built-in tab id
   * (use `replaces` to override a built-in).
   */
  id: string;

  /**
   * When set, the contribution replaces the named built-in tab in the sidebar
   * and URL space. `group`/`anchor` are ignored in this mode.
   */
  replaces?: UiBuiltinTabId;

  /** Nav section the addition lives under. Required for additions. */
  group?: UiTabNavSection;

  /** Precise placement within the section. Takes precedence over `order`. */
  anchor?: UiTabAnchor;

  /** Fallback ordering within the section when `anchor` is not provided. */
  order?: number;

  /** Rendering transport — see RFC. */
  kind: UiTabKind;

  /**
   * Content URL. Same-origin absolute path (recommended) or https:// URL that
   * must be explicitly allowlisted elsewhere before it will be rendered.
   */
  url: string;

  /** Optional escape hatch: hide the contribution without removing it. */
  disabled?: boolean;

  /** i18n key for the tab label; plain `label` below is the fallback. */
  labelI18nKey?: string;

  /** Plain fallback label used when i18n resolution fails. */
  label?: string;

  /** i18n key for the tab subtitle. */
  subtitleI18nKey?: string;

  /** Plain fallback subtitle. */
  subtitle?: string;

  /**
   * Inline translation bundles keyed by locale tag (e.g. "en", "fr").
   * Merged into the Control UI i18n store at runtime.
   */
  translations?: Record<string, Record<string, string>>;

  /** Icon name. Defaults to "puzzle" for additions, built-in icon when replacing. */
  icon?: string;

  /** `kind: "module"`-only: the ESM export name to call. Defaults to "mount". */
  moduleExportName?: string;

  /** `kind: "iframe"`-only: override the default sandbox attribute. */
  iframeSandbox?: string;
};

/**
 * Named slot ids that Control UI tabs expose for contributed replacement. Slot
 * contributions render *inside* an existing tab — the Chat tab's chrome
 * (session/agent/thinking picker, status banners, sidebar) keeps rendering
 * while the slotted contribution owns the named region.
 *
 * v1 ships exactly one slot id (`chat.surface` = message thread + input area,
 * combined). The string union is intentional — adding a new slot is a one-line
 * change here plus a matching extraction in the hosting tab.
 */
export const UI_SLOT_IDS = ["chat.surface"] as const;

export type UiSlot = (typeof UI_SLOT_IDS)[number];

/**
 * A contribution that claims a named slot inside an existing tab. Unlike
 * `UiTabContribution`, slot contributions do not carry label/icon/anchor/group
 * — they don't appear in the sidebar. The hosting tab's chrome surfaces the
 * affordances; the slot just swaps out a specific region of the body.
 */
export type UiSlotContribution = {
  /** Stable id unique across all slot contributions. */
  id: string;

  /** Which named slot the contribution claims. */
  slot: UiSlot;

  /** Rendering transport — same semantics as `UiTabContribution.kind`. */
  kind: UiTabKind;

  /** Content URL; same origin/allowlist rules as tab contributions. */
  url: string;

  /** Optional escape hatch: hide the contribution without removing it. */
  disabled?: boolean;

  /**
   * Inline translation bundles keyed by locale tag. Merged into the Control UI
   * i18n store at runtime alongside any `uiTabs[].translations` in the same
   * hello frame — the single `clearDynamicTranslations` call on hello covers
   * both contribution kinds.
   */
  translations?: Record<string, Record<string, string>>;

  /** `kind: "module"`-only: the ESM export name to call. Defaults to "mount". */
  moduleExportName?: string;

  /** `kind: "iframe"`-only: override the default sandbox attribute. */
  iframeSandbox?: string;
};
