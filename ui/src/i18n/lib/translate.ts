import { getSafeLocalStorage } from "../../local-storage.ts";
import { en } from "../locales/en.ts";
import {
  DEFAULT_LOCALE,
  SUPPORTED_LOCALES,
  isSupportedLocale,
  loadLazyLocaleTranslation,
  resolveNavigatorLocale,
} from "./registry.ts";
import type { Locale, TranslationMap } from "./types.ts";

type Subscriber = (locale: Locale) => void;

export { SUPPORTED_LOCALES, isSupportedLocale };

class I18nManager {
  private locale: Locale = DEFAULT_LOCALE;
  private translations: Partial<Record<Locale, TranslationMap>> = { [DEFAULT_LOCALE]: en };
  private subscribers: Set<Subscriber> = new Set();
  // Runtime-added translation bundles (for example extension tab labels
  // contributed via `hello.uiTabs[].translations`). Stored as flat dotted-key
  // maps and consulted before the static tree so contribution-specific keys
  // resolve without regenerating the locale bundle.
  private dynamicTranslations: Partial<Record<Locale, Map<string, string>>> = {};

  constructor() {
    this.loadLocale();
  }

  private readStoredLocale(): string | null {
    const storage = getSafeLocalStorage();
    if (!storage) {
      return null;
    }
    try {
      return storage.getItem("openclaw.i18n.locale");
    } catch {
      return null;
    }
  }

  private persistLocale(locale: Locale) {
    const storage = getSafeLocalStorage();
    if (!storage) {
      return;
    }
    try {
      storage.setItem("openclaw.i18n.locale", locale);
    } catch {
      // Ignore storage write failures in private/blocked contexts.
    }
  }

  private resolveInitialLocale(): Locale {
    const saved = this.readStoredLocale();
    if (isSupportedLocale(saved)) {
      return saved;
    }
    const language =
      typeof globalThis.navigator?.language === "string" ? globalThis.navigator.language : null;
    return resolveNavigatorLocale(language ?? "");
  }

  private loadLocale() {
    const initialLocale = this.resolveInitialLocale();
    if (initialLocale === DEFAULT_LOCALE) {
      this.locale = DEFAULT_LOCALE;
      return;
    }
    // Use the normal locale setter so startup locale loading follows the same
    // translation-loading + notify path as manual locale changes.
    void this.setLocale(initialLocale);
  }

  public getLocale(): Locale {
    return this.locale;
  }

  public async setLocale(locale: Locale) {
    const needsTranslationLoad = locale !== DEFAULT_LOCALE && !this.translations[locale];
    if (this.locale === locale && !needsTranslationLoad) {
      return;
    }

    if (needsTranslationLoad) {
      try {
        const translation = await loadLazyLocaleTranslation(locale);
        if (!translation) {
          return;
        }
        this.translations[locale] = translation;
      } catch (e) {
        console.error(`Failed to load locale: ${locale}`, e);
        return;
      }
    }

    this.locale = locale;
    this.persistLocale(locale);
    this.notify();
  }

  public registerTranslation(locale: Locale, map: TranslationMap) {
    this.translations[locale] = map;
  }

  /**
   * Merge additional flat dotted-key translations into the runtime store for
   * the given locale. Later calls overwrite earlier keys; callers that want
   * to drop contributions can pass `replace: true` to clear prior dynamic
   * entries for that locale before adding.
   */
  public mergeDynamicTranslations(
    locale: Locale,
    entries: Readonly<Record<string, string>>,
    opts?: { replace?: boolean },
  ) {
    const bucket = opts?.replace
      ? new Map<string, string>()
      : (this.dynamicTranslations[locale] ?? new Map<string, string>());
    for (const [key, value] of Object.entries(entries)) {
      if (typeof key === "string" && typeof value === "string" && key.length > 0) {
        bucket.set(key, value);
      }
    }
    this.dynamicTranslations[locale] = bucket;
    this.notify();
  }

  /**
   * Drop all dynamic translations across every locale. Called when the UI
   * reconnects and receives a fresh contribution list so stale entries from
   * the previous connection don't leak.
   */
  public clearDynamicTranslations() {
    this.dynamicTranslations = {};
    this.notify();
  }

  public subscribe(sub: Subscriber) {
    this.subscribers.add(sub);
    return () => this.subscribers.delete(sub);
  }

  private notify() {
    this.subscribers.forEach((sub) => sub(this.locale));
  }

  public t(key: string, params?: Record<string, string>): string {
    const resolved = this.resolveKey(key);
    if (typeof resolved !== "string") {
      return key;
    }
    if (params) {
      return resolved.replace(/\{(\w+)\}/g, (_, k) => params[k] || `{${k}}`);
    }
    return resolved;
  }

  private resolveKey(key: string): string | undefined {
    // Dynamic translations take precedence — they are keyed by full dotted
    // path so an extension's `labelI18nKey: "clawgUi.tabs.copilot"` lands here
    // without having to be grafted into the static nested tree.
    const currentDynamic = this.dynamicTranslations[this.locale];
    const currentHit = currentDynamic?.get(key);
    if (typeof currentHit === "string") {
      return currentHit;
    }
    if (this.locale !== DEFAULT_LOCALE) {
      const defaultDynamic = this.dynamicTranslations[DEFAULT_LOCALE];
      const defaultHit = defaultDynamic?.get(key);
      if (typeof defaultHit === "string") {
        return defaultHit;
      }
    }

    const keys = key.split(".");
    let value: unknown = this.translations[this.locale] || this.translations[DEFAULT_LOCALE];

    for (const k of keys) {
      if (value && typeof value === "object") {
        value = (value as Record<string, unknown>)[k];
      } else {
        value = undefined;
        break;
      }
    }

    if (value === undefined && this.locale !== DEFAULT_LOCALE) {
      value = this.translations[DEFAULT_LOCALE];
      for (const k of keys) {
        if (value && typeof value === "object") {
          value = (value as Record<string, unknown>)[k];
        } else {
          value = undefined;
          break;
        }
      }
    }

    return typeof value === "string" ? value : undefined;
  }
}

export const i18n = new I18nManager();
export const t = (key: string, params?: Record<string, string>) => i18n.t(key, params);
