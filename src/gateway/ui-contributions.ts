/**
 * Aggregation and validation for Control UI tab contributions.
 *
 * Two input sources feed the aggregator:
 *   - Plugin-manifest declared contributions (from `openclaw.plugin.json`'s
 *     `uiTabs` field, one entry per plugin).
 *   - Admin-declared contributions from gateway config
 *     (`gateway.controlUi.tabExtensions`).
 *
 * Config wins on id collision (an admin can shadow a plugin's tab by declaring
 * a tab with the same id). Plugin entries are processed in manifest order,
 * config entries after them, so later config entries overwrite earlier plugin
 * entries of the same id with a `shadowed-by-config` warning for visibility.
 *
 * The aggregator is deliberately pure and has no I/O — callers hand it the
 * already-parsed inputs and receive a sanitized, deterministic list.
 */

import type { OpenClawConfig } from "../config/types.openclaw.js";
import {
  UI_BUILTIN_TAB_IDS,
  UI_SLOT_IDS,
  type UiBuiltinTabId,
  type UiSlot,
  type UiSlotContribution,
  type UiTabContribution,
} from "../config/types.ui-contributions.js";
import {
  normalizePluginsConfigWithResolver,
  resolvePluginActivationState,
} from "../plugins/config-policy.js";
import { loadPluginManifestRegistry } from "../plugins/manifest-registry.js";

export type UiContributionSource = { kind: "config" } | { kind: "plugin"; pluginId: string };

export type AggregatedUiTabContribution = UiTabContribution & {
  /** Where this contribution came from — surfaced to clients for debugging. */
  source: UiContributionSource;
};

export type UiContributionWarning = {
  code:
    | "duplicate-id"
    | "reserved-builtin-id"
    | "missing-group"
    | "missing-label"
    | "duplicate-replacement"
    | "cross-origin-blocked"
    | "shadowed-by-config"
    | "disabled";
  contributionId: string;
  source: UiContributionSource;
  message: string;
};

export type PluginUiContributionGroup = {
  pluginId: string;
  tabs: ReadonlyArray<UiTabContribution>;
};

export type AggregateUiContributionsInput = {
  pluginContributions?: ReadonlyArray<PluginUiContributionGroup>;
  configContributions?: ReadonlyArray<UiTabContribution>;
  /**
   * Bare http(s) origins (no path) that cross-origin contribution URLs may use.
   * Same-origin paths never require listing. When undefined, cross-origin is
   * rejected.
   */
  allowedCrossOrigins?: ReadonlyArray<string>;
};

export type AggregateUiContributionsResult = {
  contributions: AggregatedUiTabContribution[];
  warnings: UiContributionWarning[];
};

const BUILTIN_ID_SET = new Set<string>(UI_BUILTIN_TAB_IDS);
const CONFIG_SOURCE: UiContributionSource = { kind: "config" };

export function aggregateUiContributions(
  input: AggregateUiContributionsInput,
): AggregateUiContributionsResult {
  const warnings: UiContributionWarning[] = [];
  const byId = new Map<string, AggregatedUiTabContribution>();
  const replacedBuiltins = new Map<UiBuiltinTabId, string>();
  const allowedOrigins = normalizeAllowedOrigins(input.allowedCrossOrigins);

  // Process plugin contributions first so that same-id config entries later in
  // the pipeline can shadow them.
  for (const group of input.pluginContributions ?? []) {
    const source: UiContributionSource = { kind: "plugin", pluginId: group.pluginId };
    for (const raw of group.tabs) {
      processEntry(raw, source, { byId, replacedBuiltins, allowedOrigins, warnings });
    }
  }

  for (const raw of input.configContributions ?? []) {
    processEntry(raw, CONFIG_SOURCE, { byId, replacedBuiltins, allowedOrigins, warnings });
  }

  return {
    contributions: Array.from(byId.values()),
    warnings,
  };
}

type ProcessState = {
  byId: Map<string, AggregatedUiTabContribution>;
  replacedBuiltins: Map<UiBuiltinTabId, string>;
  allowedOrigins: Set<string>;
  warnings: UiContributionWarning[];
};

function processEntry(
  raw: UiTabContribution,
  source: UiContributionSource,
  state: ProcessState,
): void {
  const { byId, replacedBuiltins, allowedOrigins, warnings } = state;
  const entry = { ...cloneContribution(raw), source };

  if (entry.disabled) {
    warnings.push({
      code: "disabled",
      contributionId: entry.id,
      source,
      message: `tab extension "${entry.id}" is disabled (${formatSource(source)})`,
    });
    return;
  }

  if (BUILTIN_ID_SET.has(entry.id)) {
    warnings.push({
      code: "reserved-builtin-id",
      contributionId: entry.id,
      source,
      message: `tab extension id "${entry.id}" collides with a built-in tab id; use "replaces" to override a built-in instead (${formatSource(source)})`,
    });
    return;
  }

  if (!entry.replaces && !entry.group) {
    warnings.push({
      code: "missing-group",
      contributionId: entry.id,
      source,
      message: `tab extension "${entry.id}" must set "replaces" or "group" (${formatSource(source)})`,
    });
    return;
  }

  if (!entry.replaces && !entry.labelI18nKey && !entry.label) {
    warnings.push({
      code: "missing-label",
      contributionId: entry.id,
      source,
      message: `tab extension "${entry.id}" must set "labelI18nKey" or "label" (${formatSource(source)})`,
    });
    return;
  }

  if (!isUrlAllowed(entry.url, allowedOrigins)) {
    warnings.push({
      code: "cross-origin-blocked",
      contributionId: entry.id,
      source,
      message: `tab extension "${entry.id}" references a cross-origin url that is not in gateway.controlUi.tabExtensionAllowedOrigins (${formatSource(source)})`,
    });
    return;
  }

  const existing = byId.get(entry.id);
  if (existing) {
    if (existing.source.kind === "plugin" && source.kind === "config") {
      // Config shadows plugin entry — surface as a warning but keep the config entry.
      warnings.push({
        code: "shadowed-by-config",
        contributionId: entry.id,
        source,
        message: `config "${entry.id}" shadows plugin contribution from "${existing.source.pluginId}"`,
      });
      removeReplacementBinding(existing, replacedBuiltins);
    } else {
      warnings.push({
        code: "duplicate-id",
        contributionId: entry.id,
        source,
        message: `duplicate tab extension id "${entry.id}" (${formatSource(source)}); keeping the first entry`,
      });
      return;
    }
  }

  if (entry.replaces) {
    const existingReplacer = replacedBuiltins.get(entry.replaces);
    if (existingReplacer && existingReplacer !== entry.id) {
      warnings.push({
        code: "duplicate-replacement",
        contributionId: entry.id,
        source,
        message: `tab extension "${entry.id}" also replaces built-in "${entry.replaces}" (already replaced by "${existingReplacer}"); keeping the first replacement`,
      });
      return;
    }
    replacedBuiltins.set(entry.replaces, entry.id);
  }

  byId.set(entry.id, entry);
}

function removeReplacementBinding(
  entry: AggregatedUiTabContribution,
  replacedBuiltins: Map<UiBuiltinTabId, string>,
): void {
  if (entry.replaces && replacedBuiltins.get(entry.replaces) === entry.id) {
    replacedBuiltins.delete(entry.replaces);
  }
}

function formatSource(source: UiContributionSource): string {
  return source.kind === "config" ? "source: config" : `source: plugin ${source.pluginId}`;
}

function cloneContribution(entry: UiTabContribution): UiTabContribution {
  return {
    ...entry,
    anchor: entry.anchor ? { ...entry.anchor } : undefined,
    translations: entry.translations
      ? Object.fromEntries(
          Object.entries(entry.translations).map(([locale, dict]) => [locale, { ...dict }]),
        )
      : undefined,
  };
}

function normalizeAllowedOrigins(raw: ReadonlyArray<string> | undefined): Set<string> {
  const out = new Set<string>();
  if (!raw) {
    return out;
  }
  for (const value of raw) {
    try {
      const parsed = new URL(value);
      out.add(`${parsed.protocol}//${parsed.host}`);
    } catch {
      // zod validation should prevent this; ignore silently.
    }
  }
  return out;
}

/**
 * Minimal view of a plugin record needed to resolve UI tab contributions.
 * Exported separately from `loadPluginManifestRegistry` so this module can be
 * unit-tested without touching the filesystem.
 */
export type PluginUiTabSource = {
  id: string;
  origin: import("../plugins/plugin-origin.types.js").PluginOrigin;
  enabledByDefault?: boolean;
  uiTabs?: ReadonlyArray<UiTabContribution>;
};

/**
 * Pure helper that filters plugin sources by enablement and calls the
 * aggregator. Suitable for unit tests that construct fake plugin records.
 */
export function aggregateUiContributionsForConfig(params: {
  config: OpenClawConfig;
  pluginSources: ReadonlyArray<PluginUiTabSource>;
}): AggregateUiContributionsResult {
  const normalizedPluginsConfig = normalizePluginsConfigWithResolver(params.config.plugins);
  const pluginContributions: PluginUiContributionGroup[] = [];
  for (const record of params.pluginSources) {
    if (!record.uiTabs?.length) {
      continue;
    }
    const activation = resolvePluginActivationState({
      id: record.id,
      origin: record.origin,
      config: normalizedPluginsConfig,
      rootConfig: params.config,
      enabledByDefault: record.enabledByDefault,
    });
    if (!activation.enabled) {
      continue;
    }
    pluginContributions.push({ pluginId: record.id, tabs: record.uiTabs });
  }
  return aggregateUiContributions({
    pluginContributions,
    configContributions: params.config.gateway?.controlUi?.tabExtensions ?? [],
    allowedCrossOrigins: params.config.gateway?.controlUi?.tabExtensionAllowedOrigins,
  });
}

/**
 * Top-level helper used by the gateway when building the `hello-ok` frame:
 * loads the plugin manifest registry, collects `uiTabs` from enabled plugins,
 * merges with admin-declared contributions from
 * `gateway.controlUi.tabExtensions`, and returns the validated list. Warnings
 * are returned alongside so the caller can log them.
 */
export function resolveUiTabContributionsForHello(params: {
  config: OpenClawConfig;
  workspaceDir?: string;
  env?: NodeJS.ProcessEnv;
}): AggregateUiContributionsResult {
  const registry = loadPluginManifestRegistry({
    config: params.config,
    workspaceDir: params.workspaceDir,
    env: params.env,
  });
  return aggregateUiContributionsForConfig({
    config: params.config,
    pluginSources: registry.plugins,
  });
}

// ---------------------------------------------------------------------------
// Slot contributions (parallel pipeline to tabs)
// ---------------------------------------------------------------------------

export type AggregatedUiSlotContribution = UiSlotContribution & {
  source: UiContributionSource;
};

export type UiSlotWarning = {
  code: "duplicate-id" | "duplicate-slot" | "invalid-slot" | "cross-origin-blocked" | "disabled";
  contributionId: string;
  source: UiContributionSource;
  message: string;
};

export type PluginUiSlotGroup = {
  pluginId: string;
  slots: ReadonlyArray<UiSlotContribution>;
};

export type AggregateUiSlotContributionsInput = {
  pluginContributions?: ReadonlyArray<PluginUiSlotGroup>;
  configContributions?: ReadonlyArray<UiSlotContribution>;
  allowedCrossOrigins?: ReadonlyArray<string>;
};

export type AggregateUiSlotContributionsResult = {
  contributions: AggregatedUiSlotContribution[];
  warnings: UiSlotWarning[];
};

const SLOT_ID_SET = new Set<string>(UI_SLOT_IDS);

export function aggregateUiSlotContributions(
  input: AggregateUiSlotContributionsInput,
): AggregateUiSlotContributionsResult {
  const warnings: UiSlotWarning[] = [];
  const byId = new Map<string, AggregatedUiSlotContribution>();
  const claimedSlots = new Map<UiSlot, string>();
  const allowedOrigins = normalizeAllowedOrigins(input.allowedCrossOrigins);

  // Plugin contributions first so config can shadow by claiming the same id.
  for (const group of input.pluginContributions ?? []) {
    const source: UiContributionSource = { kind: "plugin", pluginId: group.pluginId };
    for (const raw of group.slots) {
      processSlotEntry(raw, source, { byId, claimedSlots, allowedOrigins, warnings });
    }
  }
  for (const raw of input.configContributions ?? []) {
    processSlotEntry(raw, CONFIG_SOURCE, { byId, claimedSlots, allowedOrigins, warnings });
  }

  return {
    contributions: Array.from(byId.values()),
    warnings,
  };
}

type SlotProcessState = {
  byId: Map<string, AggregatedUiSlotContribution>;
  claimedSlots: Map<UiSlot, string>;
  allowedOrigins: Set<string>;
  warnings: UiSlotWarning[];
};

function processSlotEntry(
  raw: UiSlotContribution,
  source: UiContributionSource,
  state: SlotProcessState,
): void {
  const { byId, claimedSlots, allowedOrigins, warnings } = state;
  const entry: AggregatedUiSlotContribution = {
    ...cloneSlotContribution(raw),
    source,
  };

  if (entry.disabled) {
    warnings.push({
      code: "disabled",
      contributionId: entry.id,
      source,
      message: `slot extension "${entry.id}" is disabled (${formatSource(source)})`,
    });
    return;
  }

  if (!SLOT_ID_SET.has(entry.slot)) {
    warnings.push({
      code: "invalid-slot",
      contributionId: entry.id,
      source,
      message: `slot extension "${entry.id}" targets unknown slot "${entry.slot}" (${formatSource(source)})`,
    });
    return;
  }

  if (!isUrlAllowed(entry.url, allowedOrigins)) {
    warnings.push({
      code: "cross-origin-blocked",
      contributionId: entry.id,
      source,
      message: `slot extension "${entry.id}" references a cross-origin url that is not in gateway.controlUi.tabExtensionAllowedOrigins (${formatSource(source)})`,
    });
    return;
  }

  const existing = byId.get(entry.id);
  if (existing) {
    if (existing.source.kind === "plugin" && source.kind === "config") {
      // Config shadows plugin entry — same policy as tab aggregator.
      if (claimedSlots.get(existing.slot) === entry.id) {
        claimedSlots.delete(existing.slot);
      }
      warnings.push({
        code: "duplicate-id",
        contributionId: entry.id,
        source,
        message: `config slot "${entry.id}" shadows plugin contribution from "${existing.source.pluginId}"`,
      });
    } else {
      warnings.push({
        code: "duplicate-id",
        contributionId: entry.id,
        source,
        message: `duplicate slot extension id "${entry.id}" (${formatSource(source)}); keeping the first entry`,
      });
      return;
    }
  }

  const alreadyClaiming = claimedSlots.get(entry.slot);
  if (alreadyClaiming && alreadyClaiming !== entry.id) {
    warnings.push({
      code: "duplicate-slot",
      contributionId: entry.id,
      source,
      message: `slot "${entry.slot}" already claimed by "${alreadyClaiming}"; keeping the first claimant`,
    });
    return;
  }

  claimedSlots.set(entry.slot, entry.id);
  byId.set(entry.id, entry);
}

function cloneSlotContribution(entry: UiSlotContribution): UiSlotContribution {
  return {
    ...entry,
    translations: entry.translations
      ? Object.fromEntries(
          Object.entries(entry.translations).map(([locale, dict]) => [locale, { ...dict }]),
        )
      : undefined,
  };
}

export type PluginUiSlotSource = {
  id: string;
  origin: import("../plugins/plugin-origin.types.js").PluginOrigin;
  enabledByDefault?: boolean;
  uiSlots?: ReadonlyArray<UiSlotContribution>;
};

/** Pure helper mirroring `aggregateUiContributionsForConfig` for slots. */
export function aggregateUiSlotContributionsForConfig(params: {
  config: OpenClawConfig;
  pluginSources: ReadonlyArray<PluginUiSlotSource>;
}): AggregateUiSlotContributionsResult {
  const normalizedPluginsConfig = normalizePluginsConfigWithResolver(params.config.plugins);
  const pluginContributions: PluginUiSlotGroup[] = [];
  for (const record of params.pluginSources) {
    if (!record.uiSlots?.length) {
      continue;
    }
    const activation = resolvePluginActivationState({
      id: record.id,
      origin: record.origin,
      config: normalizedPluginsConfig,
      rootConfig: params.config,
      enabledByDefault: record.enabledByDefault,
    });
    if (!activation.enabled) {
      continue;
    }
    pluginContributions.push({ pluginId: record.id, slots: record.uiSlots });
  }
  return aggregateUiSlotContributions({
    pluginContributions,
    configContributions: params.config.gateway?.controlUi?.slotExtensions ?? [],
    allowedCrossOrigins: params.config.gateway?.controlUi?.tabExtensionAllowedOrigins,
  });
}

/** Resolver called from the hello builder for slot contributions. */
export function resolveUiSlotContributionsForHello(params: {
  config: OpenClawConfig;
  workspaceDir?: string;
  env?: NodeJS.ProcessEnv;
}): AggregateUiSlotContributionsResult {
  const registry = loadPluginManifestRegistry({
    config: params.config,
    workspaceDir: params.workspaceDir,
    env: params.env,
  });
  return aggregateUiSlotContributionsForConfig({
    config: params.config,
    pluginSources: registry.plugins,
  });
}

function isUrlAllowed(url: string, allowedOrigins: Set<string>): boolean {
  // Same-origin paths — always allowed. Absolute URLs must match an origin in
  // the allowlist. The gateway doesn't know its own origin at config-aggregation
  // time (multiple listeners, reverse proxies, etc.), so we treat "no scheme"
  // as same-origin without further checks.
  if (url.startsWith("/")) {
    return true;
  }
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return false;
    }
    const origin = `${parsed.protocol}//${parsed.host}`;
    return allowedOrigins.has(origin);
  } catch {
    return false;
  }
}
