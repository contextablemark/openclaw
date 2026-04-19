import { t } from "../i18n/index.ts";
import type { IconName } from "./icons.js";
import { normalizeLowercaseStringOrEmpty } from "./string-coerce.ts";

// ---------------------------------------------------------------------------
// Built-in tabs
// ---------------------------------------------------------------------------

/**
 * Canonical ordered list of built-in Control UI tabs, grouped by sidebar nav
 * section. Extension contributions splice into these groups at runtime via
 * `setExtensionTabs` but the built-in list never changes after module load.
 */
export const TAB_GROUPS_BUILTIN = [
  { label: "chat", tabs: ["chat"] },
  {
    label: "control",
    tabs: ["overview", "channels", "instances", "sessions", "usage", "cron"],
  },
  { label: "agent", tabs: ["agents", "skills", "nodes", "dreams"] },
  {
    label: "settings",
    tabs: [
      "config",
      "communications",
      "appearance",
      "automation",
      "infrastructure",
      "aiAgents",
      "debug",
      "logs",
    ],
  },
] as const;

export type BuiltinTab =
  | "agents"
  | "overview"
  | "channels"
  | "instances"
  | "sessions"
  | "usage"
  | "cron"
  | "skills"
  | "nodes"
  | "chat"
  | "config"
  | "communications"
  | "appearance"
  | "automation"
  | "infrastructure"
  | "aiAgents"
  | "debug"
  | "logs"
  | "dreams";

/**
 * Runtime Tab type. Built-in ids are literal string unions; contributed tab
 * ids widen to `string`. Callers that switch on built-in cases stay exhaustive
 * over the literal subset; the default branch handles extension tabs.
 */
export type Tab = BuiltinTab | (string & {});

const BUILTIN_TAB_PATHS: Record<BuiltinTab, string> = {
  agents: "/agents",
  overview: "/overview",
  channels: "/channels",
  instances: "/instances",
  sessions: "/sessions",
  usage: "/usage",
  cron: "/cron",
  skills: "/skills",
  nodes: "/nodes",
  chat: "/chat",
  config: "/config",
  communications: "/communications",
  appearance: "/appearance",
  automation: "/automation",
  infrastructure: "/infrastructure",
  aiAgents: "/ai-agents",
  debug: "/debug",
  logs: "/logs",
  dreams: "/dreaming",
};

const PATH_ALIASES: Record<string, BuiltinTab> = {
  "/dreams": "dreams",
};

const BUILTIN_TAB_ID_SET = new Set<string>(Object.keys(BUILTIN_TAB_PATHS));

function isBuiltinTabId(value: string): value is BuiltinTab {
  return BUILTIN_TAB_ID_SET.has(value);
}

// Backward-compatible alias for existing call sites that spell the path-map
// and group-list with the old names.
export const TAB_PATHS = BUILTIN_TAB_PATHS;

// ---------------------------------------------------------------------------
// Extension tab registry (populated from the gateway hello.uiTabs payload)
// ---------------------------------------------------------------------------

export type NavSection = "chat" | "control" | "agent" | "settings";

export type ExtensionTabAnchor =
  | { after: string }
  | { before: string }
  | { start: true }
  | { end: true };

export type ExtensionTabSource = { kind: "config" } | { kind: "plugin"; pluginId: string };

export type ExtensionTabKind = "module" | "iframe";

/**
 * Shape of a contribution as seen by the UI after it is received on the
 * `hello-ok` frame. Mirrors `AggregatedUiTabContribution` from the gateway
 * side but is re-declared here so `ui/` stays independent of `src/`.
 */
export type ExtensionTabContribution = {
  id: string;
  replaces?: BuiltinTab;
  group?: NavSection;
  anchor?: ExtensionTabAnchor;
  order?: number;
  kind: ExtensionTabKind;
  url: string;
  disabled?: boolean;
  labelI18nKey?: string;
  label?: string;
  subtitleI18nKey?: string;
  subtitle?: string;
  translations?: Record<string, Record<string, string>>;
  icon?: IconName;
  moduleExportName?: string;
  iframeSandbox?: string;
  source: ExtensionTabSource;
};

type ExtensionTabRegistry = {
  additions: ExtensionTabContribution[];
  replacements: Map<BuiltinTab, ExtensionTabContribution>;
  byId: Map<string, ExtensionTabContribution>;
};

const EMPTY_REGISTRY: ExtensionTabRegistry = {
  additions: [],
  replacements: new Map(),
  byId: new Map(),
};

let registry: ExtensionTabRegistry = EMPTY_REGISTRY;

export function setExtensionTabs(contributions: ReadonlyArray<ExtensionTabContribution>): void {
  if (contributions.length === 0) {
    registry = EMPTY_REGISTRY;
    return;
  }
  const additions: ExtensionTabContribution[] = [];
  const replacements = new Map<BuiltinTab, ExtensionTabContribution>();
  const byId = new Map<string, ExtensionTabContribution>();
  for (const raw of contributions) {
    // Defense in depth: the gateway already validated, but if an older gateway
    // forwards an entry we don't recognize, skip rather than corrupt the nav.
    if (!raw || typeof raw.id !== "string") {
      continue;
    }
    if (isBuiltinTabId(raw.id)) {
      continue;
    }
    if (raw.disabled) {
      continue;
    }
    byId.set(raw.id, raw);
    if (raw.replaces && isBuiltinTabId(raw.replaces)) {
      replacements.set(raw.replaces, raw);
    } else if (raw.group) {
      additions.push(raw);
    }
  }
  registry = { additions, replacements, byId };
}

export function getExtensionTabs(): ReadonlyArray<ExtensionTabContribution> {
  return registry.additions.concat(Array.from(registry.replacements.values()));
}

// ---------------------------------------------------------------------------
// Extension slot registry (populated from hello.uiSlots)
// ---------------------------------------------------------------------------

/**
 * v1 ships exactly one slot id. See `UI_SLOT_IDS` on the gateway side. Keeping
 * the UI list in sync is checked by a contract test in `navigation.registry`.
 */
export type UiSlot = "chat.surface";

export type ExtensionSlotContribution = {
  id: string;
  slot: UiSlot;
  kind: ExtensionTabKind;
  url: string;
  disabled?: boolean;
  translations?: Record<string, Record<string, string>>;
  moduleExportName?: string;
  iframeSandbox?: string;
  source: ExtensionTabSource;
};

type ExtensionSlotRegistry = {
  bySlot: Map<UiSlot, ExtensionSlotContribution>;
  byId: Map<string, ExtensionSlotContribution>;
};

const EMPTY_SLOT_REGISTRY: ExtensionSlotRegistry = {
  bySlot: new Map(),
  byId: new Map(),
};

let slotRegistry: ExtensionSlotRegistry = EMPTY_SLOT_REGISTRY;

export function setExtensionSlots(contributions: ReadonlyArray<ExtensionSlotContribution>): void {
  if (contributions.length === 0) {
    slotRegistry = EMPTY_SLOT_REGISTRY;
    return;
  }
  const bySlot = new Map<UiSlot, ExtensionSlotContribution>();
  const byId = new Map<string, ExtensionSlotContribution>();
  for (const raw of contributions) {
    if (!raw || typeof raw.id !== "string" || typeof raw.slot !== "string") {
      continue;
    }
    if (raw.disabled) {
      continue;
    }
    // Gateway already enforces one contribution per slot; defense in depth.
    if (bySlot.has(raw.slot)) {
      continue;
    }
    bySlot.set(raw.slot, raw);
    byId.set(raw.id, raw);
  }
  slotRegistry = { bySlot, byId };
}

export function getSlotContribution(slot: UiSlot): ExtensionSlotContribution | undefined {
  return slotRegistry.bySlot.get(slot);
}

export function getExtensionSlots(): ReadonlyArray<ExtensionSlotContribution> {
  return Array.from(slotRegistry.bySlot.values());
}

export function getExtensionTabById(id: string): ExtensionTabContribution | undefined {
  return registry.byId.get(id);
}

export function getReplacementFor(tab: BuiltinTab): ExtensionTabContribution | undefined {
  return registry.replacements.get(tab);
}

export function isExtensionTab(tab: Tab): boolean {
  return typeof tab === "string" && !isBuiltinTabId(tab) && registry.byId.has(tab);
}

// ---------------------------------------------------------------------------
// Group composition (built-ins + contributions, deterministic placement)
// ---------------------------------------------------------------------------

export type TabGroup = { label: NavSection; tabs: readonly string[] };

/**
 * Materialize the sidebar nav groups with extension tabs spliced in. Called
 * on every render; cheap because the registry is already indexed.
 *
 * Rules:
 *   - Replacements hide the built-in they claim — the built-in id is dropped
 *     from its section and the replacement's own id takes its place.
 *   - Additions honor `anchor` first (after/before/start/end), then `order`,
 *     then fall back to append-to-section.
 */
export function getTabGroups(): readonly TabGroup[] {
  if (registry.additions.length === 0 && registry.replacements.size === 0) {
    return TAB_GROUPS_BUILTIN;
  }
  const groups: { label: NavSection; tabs: string[] }[] = TAB_GROUPS_BUILTIN.map((group) => ({
    label: group.label,
    tabs: group.tabs.map((id) => {
      const replacement = registry.replacements.get(id as BuiltinTab);
      return replacement ? replacement.id : id;
    }),
  }));
  const byGroup = new Map<NavSection, { label: NavSection; tabs: string[] }>();
  for (const group of groups) {
    byGroup.set(group.label, group);
  }

  const additionsWithAnchor: ExtensionTabContribution[] = [];
  const additionsPlain: ExtensionTabContribution[] = [];
  for (const entry of registry.additions) {
    if (entry.anchor) {
      additionsWithAnchor.push(entry);
    } else {
      additionsPlain.push(entry);
    }
  }

  for (const entry of additionsWithAnchor) {
    if (!entry.group) {
      continue;
    }
    const group = byGroup.get(entry.group);
    if (!group) {
      continue;
    }
    const anchor = entry.anchor!;
    if ("start" in anchor) {
      group.tabs.unshift(entry.id);
      continue;
    }
    if ("end" in anchor) {
      group.tabs.push(entry.id);
      continue;
    }
    const target = "after" in anchor ? anchor.after : anchor.before;
    const idx = group.tabs.indexOf(target);
    if (idx < 0) {
      // Target not found (could be another extension that wasn't registered
      // or a built-in outside this group). Append as a safe default.
      group.tabs.push(entry.id);
      continue;
    }
    const insertAt = "after" in anchor ? idx + 1 : idx;
    group.tabs.splice(insertAt, 0, entry.id);
  }

  // Plain additions: sort by order (stable, numeric ascending, undefined last)
  // then append to their section. Stable sort preserves registration order for
  // entries with equal `order`.
  const plainSorted = [...additionsPlain].toSorted((a, b) => {
    const oa = a.order ?? Number.POSITIVE_INFINITY;
    const ob = b.order ?? Number.POSITIVE_INFINITY;
    return oa - ob;
  });
  for (const entry of plainSorted) {
    if (!entry.group) {
      continue;
    }
    const group = byGroup.get(entry.group);
    if (!group) {
      continue;
    }
    group.tabs.push(entry.id);
  }

  return groups;
}

/**
 * Backward-compatible alias. Old call sites that read `TAB_GROUPS` directly
 * should prefer `getTabGroups()`; this alias updates lazily by returning a
 * Proxy-like accessor each read.
 */
export const TAB_GROUPS = new Proxy([] as unknown as readonly TabGroup[], {
  get(_target, prop) {
    const groups = getTabGroups();
    const value = Reflect.get(groups, prop, groups);
    return typeof value === "function" ? value.bind(groups) : value;
  },
  has(_target, prop) {
    return prop in getTabGroups();
  },
  ownKeys(_target) {
    return Reflect.ownKeys(getTabGroups());
  },
  getOwnPropertyDescriptor(_target, prop) {
    return Reflect.getOwnPropertyDescriptor(getTabGroups(), prop);
  },
});

// ---------------------------------------------------------------------------
// Path helpers (built-ins keep their original paths, extensions use /x/<id>)
// ---------------------------------------------------------------------------

function extensionTabPath(id: string): string {
  return `/x/${id}`;
}

function getRegisteredPath(tab: string): string | undefined {
  if (isBuiltinTabId(tab)) {
    return BUILTIN_TAB_PATHS[tab];
  }
  if (registry.byId.has(tab)) {
    // Replacement tabs reuse the built-in path they're replacing.
    const entry = registry.byId.get(tab)!;
    if (entry.replaces) {
      return BUILTIN_TAB_PATHS[entry.replaces];
    }
    return extensionTabPath(tab);
  }
  return undefined;
}

export function normalizeBasePath(basePath: string): string {
  if (!basePath) {
    return "";
  }
  let base = basePath.trim();
  if (!base.startsWith("/")) {
    base = `/${base}`;
  }
  if (base === "/") {
    return "";
  }
  if (base.endsWith("/")) {
    base = base.slice(0, -1);
  }
  return base;
}

export function normalizePath(path: string): string {
  if (!path) {
    return "/";
  }
  let normalized = path.trim();
  if (!normalized.startsWith("/")) {
    normalized = `/${normalized}`;
  }
  if (normalized.length > 1 && normalized.endsWith("/")) {
    normalized = normalized.slice(0, -1);
  }
  return normalized;
}

export function pathForTab(tab: Tab, basePath = ""): string {
  const base = normalizeBasePath(basePath);
  const path = getRegisteredPath(tab) ?? extensionTabPath(tab);
  return base ? `${base}${path}` : path;
}

export function tabFromPath(pathname: string, basePath = ""): Tab | null {
  const base = normalizeBasePath(basePath);
  let path = pathname || "/";
  if (base) {
    if (path === base) {
      path = "/";
    } else if (path.startsWith(`${base}/`)) {
      path = path.slice(base.length);
    }
  }
  let normalized = normalizeLowercaseStringOrEmpty(normalizePath(path));
  if (normalized.endsWith("/index.html")) {
    normalized = "/";
  }
  if (normalized === "/") {
    // If "chat" has been replaced by an extension, root still routes there.
    const chatReplacement = registry.replacements.get("chat");
    return chatReplacement ? chatReplacement.id : "chat";
  }
  // Built-in path match (or alias) — may be shadowed by a replacement.
  const aliasMatch = PATH_ALIASES[normalized];
  const builtinHit = aliasMatch ?? findBuiltinByPath(normalized);
  if (builtinHit) {
    const replacement = registry.replacements.get(builtinHit);
    return replacement ? replacement.id : builtinHit;
  }
  // Extension tab path (/x/<id>)
  if (normalized.startsWith("/x/")) {
    const extId = normalized.slice(3);
    if (extId && registry.byId.has(extId)) {
      return extId;
    }
  }
  return null;
}

function findBuiltinByPath(path: string): BuiltinTab | undefined {
  for (const [tab, builtinPath] of Object.entries(BUILTIN_TAB_PATHS)) {
    if (builtinPath === path) {
      return tab as BuiltinTab;
    }
  }
  return undefined;
}

export function inferBasePathFromPathname(pathname: string): string {
  let normalized = normalizePath(pathname);
  if (normalized.endsWith("/index.html")) {
    normalized = normalizePath(normalized.slice(0, -"/index.html".length));
  }
  if (normalized === "/") {
    return "";
  }
  const segments = normalized.split("/").filter(Boolean);
  if (segments.length === 0) {
    return "";
  }
  const knownPaths = new Set<string>([
    ...Object.values(BUILTIN_TAB_PATHS),
    ...Object.keys(PATH_ALIASES),
  ]);
  for (let i = 0; i < segments.length; i++) {
    const candidate = normalizeLowercaseStringOrEmpty(`/${segments.slice(i).join("/")}`);
    if (knownPaths.has(candidate)) {
      const prefix = segments.slice(0, i);
      return prefix.length ? `/${prefix.join("/")}` : "";
    }
    // Extension paths like /x/<id>
    if (candidate.startsWith("/x/")) {
      const extId = candidate.slice(3);
      if (extId && registry.byId.has(extId)) {
        const prefix = segments.slice(0, i);
        return prefix.length ? `/${prefix.join("/")}` : "";
      }
    }
  }
  return `/${segments.join("/")}`;
}

// ---------------------------------------------------------------------------
// Presentation helpers (icon / title / subtitle)
// ---------------------------------------------------------------------------

const DEFAULT_EXTENSION_ICON: IconName = "puzzle";

export function iconForTab(tab: Tab): IconName {
  if (typeof tab === "string" && !isBuiltinTabId(tab)) {
    const entry = registry.byId.get(tab);
    if (!entry) {
      // Unknown id that isn't a registered extension — preserve pre-extension
      // fallback of "folder" for any stray/unexpected values.
      return iconForBuiltinTab(tab as BuiltinTab);
    }
    if (entry.icon) {
      return entry.icon;
    }
    if (entry.replaces) {
      return iconForBuiltinTab(entry.replaces);
    }
    return DEFAULT_EXTENSION_ICON;
  }
  return iconForBuiltinTab(tab);
}

function iconForBuiltinTab(tab: BuiltinTab): IconName {
  switch (tab) {
    case "agents":
      return "folder";
    case "chat":
      return "messageSquare";
    case "overview":
      return "barChart";
    case "channels":
      return "link";
    case "instances":
      return "radio";
    case "sessions":
      return "fileText";
    case "usage":
      return "barChart";
    case "cron":
      return "loader";
    case "skills":
      return "zap";
    case "nodes":
      return "monitor";
    case "config":
      return "settings";
    case "communications":
      return "send";
    case "appearance":
      return "spark";
    case "automation":
      return "terminal";
    case "infrastructure":
      return "globe";
    case "aiAgents":
      return "brain";
    case "debug":
      return "bug";
    case "logs":
      return "scrollText";
    case "dreams":
      return "moon";
    default:
      return "folder";
  }
}

export function titleForTab(tab: Tab): string {
  if (typeof tab === "string" && !isBuiltinTabId(tab)) {
    const entry = registry.byId.get(tab);
    if (entry) {
      if (entry.labelI18nKey) {
        const translated = t(entry.labelI18nKey);
        // `t()` returns the key itself when unresolved — fall back to the plain
        // label in that case so the UI never shows raw i18n keys.
        if (translated !== entry.labelI18nKey) {
          return translated;
        }
      }
      if (entry.label) {
        return entry.label;
      }
      if (entry.replaces) {
        return t(`tabs.${entry.replaces}`);
      }
      return entry.id;
    }
  }
  return t(`tabs.${tab}`);
}

export function subtitleForTab(tab: Tab): string {
  if (typeof tab === "string" && !isBuiltinTabId(tab)) {
    const entry = registry.byId.get(tab);
    if (entry) {
      if (entry.subtitleI18nKey) {
        const translated = t(entry.subtitleI18nKey);
        if (translated !== entry.subtitleI18nKey) {
          return translated;
        }
      }
      if (entry.subtitle) {
        return entry.subtitle;
      }
      if (entry.replaces) {
        return t(`subtitles.${entry.replaces}`);
      }
      return "";
    }
  }
  return t(`subtitles.${tab}`);
}
