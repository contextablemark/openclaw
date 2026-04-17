/**
 * Aggregation and validation for Control UI tab contributions.
 *
 * In this milestone the only input source is the gateway config
 * (`gateway.controlUi.tabExtensions`). A future milestone adds plugin-manifest
 * declared contributions; when that lands, the same aggregator merges both
 * sources with config entries winning on id collisions.
 *
 * The aggregator is deliberately pure and has no I/O — callers hand it the
 * already-parsed config slice and receive a sanitized, deterministic list.
 */

import {
  UI_BUILTIN_TAB_IDS,
  type UiBuiltinTabId,
  type UiTabContribution,
} from "../config/types.ui-contributions.js";

export type UiContributionWarning = {
  code:
    | "duplicate-id"
    | "reserved-builtin-id"
    | "missing-group"
    | "duplicate-replacement"
    | "cross-origin-blocked"
    | "disabled";
  contributionId: string;
  message: string;
};

export type AggregateUiContributionsInput = {
  configContributions?: ReadonlyArray<UiTabContribution>;
  /**
   * Bare http(s) origins (no path) that cross-origin contribution URLs may use.
   * Same-origin paths never require listing. When undefined, cross-origin is
   * rejected.
   */
  allowedCrossOrigins?: ReadonlyArray<string>;
};

export type AggregateUiContributionsResult = {
  contributions: UiTabContribution[];
  warnings: UiContributionWarning[];
};

const BUILTIN_ID_SET = new Set<string>(UI_BUILTIN_TAB_IDS);

export function aggregateUiContributions(
  input: AggregateUiContributionsInput,
): AggregateUiContributionsResult {
  const warnings: UiContributionWarning[] = [];
  const byId = new Map<string, UiTabContribution>();
  const replacedBuiltins = new Map<UiBuiltinTabId, string>();
  const allowedOrigins = normalizeAllowedOrigins(input.allowedCrossOrigins);

  for (const raw of input.configContributions ?? []) {
    const entry = cloneContribution(raw);

    if (entry.disabled) {
      warnings.push({
        code: "disabled",
        contributionId: entry.id,
        message: `tab extension "${entry.id}" is disabled in config`,
      });
      continue;
    }

    if (BUILTIN_ID_SET.has(entry.id)) {
      warnings.push({
        code: "reserved-builtin-id",
        contributionId: entry.id,
        message: `tab extension id "${entry.id}" collides with a built-in tab id; use "replaces" to override a built-in instead`,
      });
      continue;
    }

    if (!entry.replaces && !entry.group) {
      warnings.push({
        code: "missing-group",
        contributionId: entry.id,
        message: `tab extension "${entry.id}" must set "replaces" or "group"`,
      });
      continue;
    }

    if (!isUrlAllowed(entry.url, allowedOrigins)) {
      warnings.push({
        code: "cross-origin-blocked",
        contributionId: entry.id,
        message: `tab extension "${entry.id}" references a cross-origin url that is not in gateway.controlUi.tabExtensionAllowedOrigins`,
      });
      continue;
    }

    if (byId.has(entry.id)) {
      warnings.push({
        code: "duplicate-id",
        contributionId: entry.id,
        message: `duplicate tab extension id "${entry.id}"; keeping the first entry`,
      });
      continue;
    }

    if (entry.replaces) {
      const existingReplacer = replacedBuiltins.get(entry.replaces);
      if (existingReplacer) {
        warnings.push({
          code: "duplicate-replacement",
          contributionId: entry.id,
          message: `tab extension "${entry.id}" also replaces built-in "${entry.replaces}" (already replaced by "${existingReplacer}"); keeping the first replacement`,
        });
        continue;
      }
      replacedBuiltins.set(entry.replaces, entry.id);
    }

    byId.set(entry.id, entry);
  }

  return {
    contributions: Array.from(byId.values()),
    warnings,
  };
}

function cloneContribution(entry: UiTabContribution): UiTabContribution {
  // Shallow clone; nested objects (anchor, translations) are small and are
  // already JSON-shaped after zod validation.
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
