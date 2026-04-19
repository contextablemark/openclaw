import { z } from "zod";
import { UI_BUILTIN_TAB_IDS, UI_SLOT_IDS } from "./types.ui-contributions.js";

const BUILTIN_TAB_ID_SET = new Set<string>(UI_BUILTIN_TAB_IDS);
const SLOT_ID_SET = new Set<string>(UI_SLOT_IDS);

const NavSectionSchema = z.union([
  z.literal("chat"),
  z.literal("control"),
  z.literal("agent"),
  z.literal("settings"),
]);

const UiTabKindSchema = z.union([z.literal("module"), z.literal("iframe")]);

const UiTabAnchorSchema = z.union([
  z.object({ after: z.string().min(1) }).strict(),
  z.object({ before: z.string().min(1) }).strict(),
  z.object({ start: z.literal(true) }).strict(),
  z.object({ end: z.literal(true) }).strict(),
]);

export const UiTabContributionSchema = z
  .object({
    // Id must not collide with built-in tab ids; use `replaces` to override one.
    id: z
      .string()
      .min(1)
      .refine((value) => !BUILTIN_TAB_ID_SET.has(value), {
        message: "id must not equal a built-in tab id; use `replaces` to override a built-in",
      }),
    replaces: z
      .string()
      .refine((value) => BUILTIN_TAB_ID_SET.has(value), {
        message: "replaces must be one of the built-in tab ids",
      })
      .optional(),
    group: NavSectionSchema.optional(),
    anchor: UiTabAnchorSchema.optional(),
    order: z.number().int().optional(),
    kind: UiTabKindSchema,
    url: z.string().min(1),
    disabled: z.boolean().optional(),
    labelI18nKey: z.string().min(1).optional(),
    label: z.string().min(1).optional(),
    subtitleI18nKey: z.string().min(1).optional(),
    subtitle: z.string().min(1).optional(),
    translations: z.record(z.string().min(1), z.record(z.string().min(1), z.string())).optional(),
    icon: z.string().min(1).optional(),
    moduleExportName: z.string().min(1).optional(),
    iframeSandbox: z.string().min(1).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (!value.replaces && !value.group) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          "contributions must set either `replaces` (to override a built-in) or `group` (for additions)",
        path: ["group"],
      });
    }
    if (!value.replaces && !value.labelI18nKey && !value.label) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "additions must provide `labelI18nKey` or `label`",
        path: ["label"],
      });
    }
  });

const UiSlotSchema = z
  .string()
  .min(1)
  .refine((value) => SLOT_ID_SET.has(value), {
    message: `slot must be one of: ${Array.from(SLOT_ID_SET).join(", ")}`,
  });

export const UiSlotContributionSchema = z
  .object({
    id: z.string().min(1),
    slot: UiSlotSchema,
    kind: UiTabKindSchema,
    url: z.string().min(1),
    disabled: z.boolean().optional(),
    translations: z.record(z.string().min(1), z.record(z.string().min(1), z.string())).optional(),
    moduleExportName: z.string().min(1).optional(),
    iframeSandbox: z.string().min(1).optional(),
  })
  .strict();

export const UiTabExtensionAllowedOriginSchema = z
  .string()
  .min(1)
  .refine(
    (value) => {
      try {
        const parsed = new URL(value);
        return (
          (parsed.protocol === "https:" || parsed.protocol === "http:") &&
          parsed.pathname === "/" &&
          parsed.search === "" &&
          parsed.hash === ""
        );
      } catch {
        return false;
      }
    },
    {
      message: "must be a bare http(s) origin like https://example.com (no path)",
    },
  );
