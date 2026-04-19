import { Type } from "@sinclair/typebox";
import { UI_BUILTIN_TAB_IDS, UI_SLOT_IDS } from "../../../config/types.ui-contributions.js";
import { NonEmptyString } from "./primitives.js";

/**
 * TypeBox shapes for Control UI tab contributions emitted in the `hello-ok`
 * frame. These mirror `UiTabContribution` from `src/config/types.ui-contributions.ts`
 * and the `AggregatedUiTabContribution` shape produced by
 * `src/gateway/ui-contributions.ts`. The config + plugin ingestion paths do
 * their own zod validation; these schemas exist to keep the gateway wire
 * contract typed and to feed codegen (`pnpm protocol:gen` + Swift).
 */

const NavSectionSchema = Type.Union([
  Type.Literal("chat"),
  Type.Literal("control"),
  Type.Literal("agent"),
  Type.Literal("settings"),
]);

const BuiltinTabIdSchema = Type.Union(UI_BUILTIN_TAB_IDS.map((id) => Type.Literal(id)));

const AnchorSchema = Type.Union([
  Type.Object({ after: NonEmptyString }, { additionalProperties: false }),
  Type.Object({ before: NonEmptyString }, { additionalProperties: false }),
  Type.Object({ start: Type.Literal(true) }, { additionalProperties: false }),
  Type.Object({ end: Type.Literal(true) }, { additionalProperties: false }),
]);

const TabKindSchema = Type.Union([Type.Literal("module"), Type.Literal("iframe")]);

const UiTabSourceSchema = Type.Union([
  Type.Object({ kind: Type.Literal("config") }, { additionalProperties: false }),
  Type.Object(
    { kind: Type.Literal("plugin"), pluginId: NonEmptyString },
    { additionalProperties: false },
  ),
]);

const TranslationsSchema = Type.Record(NonEmptyString, Type.Record(NonEmptyString, Type.String()));

export const UiTabContributionSchema = Type.Object(
  {
    id: NonEmptyString,
    replaces: Type.Optional(BuiltinTabIdSchema),
    group: Type.Optional(NavSectionSchema),
    anchor: Type.Optional(AnchorSchema),
    order: Type.Optional(Type.Integer()),
    kind: TabKindSchema,
    url: NonEmptyString,
    disabled: Type.Optional(Type.Boolean()),
    labelI18nKey: Type.Optional(NonEmptyString),
    label: Type.Optional(NonEmptyString),
    subtitleI18nKey: Type.Optional(NonEmptyString),
    subtitle: Type.Optional(NonEmptyString),
    translations: Type.Optional(TranslationsSchema),
    icon: Type.Optional(NonEmptyString),
    moduleExportName: Type.Optional(NonEmptyString),
    iframeSandbox: Type.Optional(NonEmptyString),
    source: UiTabSourceSchema,
  },
  { additionalProperties: false },
);

const SlotIdSchema = Type.Union(UI_SLOT_IDS.map((id) => Type.Literal(id)));

export const UiSlotContributionSchema = Type.Object(
  {
    id: NonEmptyString,
    slot: SlotIdSchema,
    kind: TabKindSchema,
    url: NonEmptyString,
    disabled: Type.Optional(Type.Boolean()),
    translations: Type.Optional(TranslationsSchema),
    moduleExportName: Type.Optional(NonEmptyString),
    iframeSandbox: Type.Optional(NonEmptyString),
    source: UiTabSourceSchema,
  },
  { additionalProperties: false },
);
