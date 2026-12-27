# Changelog

All notable changes to this package are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this package adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.12.0] - 2026-12-27

Arranging openings: a chosen place, size and swing per element.

### Added

- `ElementSizeSchema` (`{ widthMm, heightMm }`), `ElementSwingSchema` (`{ side: 'LEFT' | 'RIGHT', opens: 'IN' | 'OUT' }`), `DEFAULT_SWING` (`LEFT`, `IN`), their types, and optional `size` and `swing` on `RoomElementSchema`.
- `swing` on the placed openings of `RoomLayoutSchema`: `null` for windows and arches. It is optional so that layouts saved by 0.11.0 still parse.
- `openingSpans({ room, elements, catalog, clientId })`: the free gaps of every wall where the whole opening can lie, with corner offsets and gaps to the other openings already taken into account.
- `nearestOffset(spans, { wall, offsetMm, widthMm })`: the offset on that wall closest to the target, or `null` when the width does not fit.

### Changed

- `layoutRoom` honours `placement`: openings whose requested place is free stay exactly there, the other pinned ones move to the nearest free place on the same wall, and the rest are placed by the 0.11.0 rules around them. `bottomMm` of a placement applies to windows only.
- `layoutRoom` honours `size`, clamped to the limits of the type. An opening with its own size is never reduced further and goes to `skipped` when it does not fit.
- The floor skirting also breaks at a window whose bottom is lower than the skirting height.
- Without `placement`, `size` and `swing` the result equals 0.11.0 apart from the new `swing` field.

`estimate`, `cuts` and `PricingDataSchema` are unchanged.

## [0.11.0] - 2026-12-20

Renovation elements: doors, windows, arches, balcony blocks, skirting, casings and window sills.

### Added

- `ElementTypeSchema`, `RoomElementSchema`, `ElementCatalogSchema`, `RoomLayoutSchema`, `SnapshotElementsSchema` and their types. Sizes are whole millimetres; a size range is `{ min, default, max }`.
- Optional `elements` on rooms of `RoomConfigurationSchema`: up to 40 entries with unique `clientId`. `null` or absent means the default set of the room type; an array, even an empty one, is the visitor's set.
- `ELEMENT_KINDS`, `OPENING_KINDS`, `elementGroup(kind)` and `kindTraits(kind)`: what a kind breaks, carries and how it swings.
- `resolveRoomElements(room, catalog)`: expands a room without its own set into the default set of its room type, ordered by kind, with stable `clientId` values; drops entries whose type is unknown or disabled.
- `layoutRoom({ room, elements, catalog })`: places openings on walls A–D (the first interior door by the corner of wall A, the first window in the middle of wall B, the rest in the first free gap), reduces them to the minimum size when the default does not fit, lists the ones that still do not fit in `skipped`, and derives floor and ceiling skirting runs, casings and sills. Appending an entry never moves the earlier ones.

`estimate`, `cuts` and `PricingDataSchema` are unchanged.

## [0.10.0] - 2026-12-11

Construction cuts.

### Added

- `surfacePrep` (`FULL`, `PUTTY`, `NONE`, default `FULL`) on `PricingMaterialType`: how much surface preparation a finish of the material type needs.
- `cuts(configuration, data, estimate)`: splits the priced estimate lines of each room into construction layers (floor, walls, ceiling) by layer templates, with status, thickness, hatch and price per layer, and checks compatibility rules. The sum of a room's new and problem layers equals its estimate lines to the cent.
- Compatibility rules in `cuts()`: a rule that matches the covering of a construction and is not satisfied by the product marks the finish layer `PROBLEM` (the price of the layer is unchanged) and adds a numbered remark with the messages of all fired rules in `sortOrder`, `key` order. Layers carry the remark number as `revision`. Rules of severity `HINT` only add entries to `hints`. A rule is skipped for a product that does not have its attribute.
- Each remark offers a `replacement`: the available product of the same category that has the attributes of the fired rules, that no problem rule rejects, whose materials line the estimate prices, and that changes the single-room estimate total the least, with the change in `deltaCents`. Ties go to the earlier product; without a candidate the field is absent.
- `cardTags(input, configuration, data)`: compatibility tags for product cards of a category, from rules of severity `PROBLEM`.
- `LayerTemplateSchema`, `CompatibilityRuleSchema`, `CutsSchema`, `HATCH_MATERIALS`, `COMPAT_ATTRIBUTES`.
- Template layers accept `when.heatedFloor: false`, so a layer can exist only in a room without heated floor.
- `context.surfaceLayerKeys` on `CompatibilityRule`: the rule applies when any construction of the same surface in the same room, including the checked one, has an active layer with one of the keys.
- A `PREP` layer binding accepts an optional `ruleId`: in a full renovation the layer is included in that base rule like a `BASE` layer, in a partial one it still claims the surface preparation.
- In a full renovation a layer bound to a base rule (`BASE`, or `PREP` with `ruleId`) is `INCLUDED` only where the estimate contains that rule's line; where the rule charges nothing (for example plaster after the rough level) the layer is `EXISTING`.
- Optional `PricingData` keys for layer templates, compatibility rules and product thickness. Payloads of 0.9.0 still parse.
- `plasterArea` variable of `SURFACE` formulas: the surface area whose finishes need plaster (material types with `surfacePrep: FULL`). `puttyArea` now also excludes finishes of material types with `surfacePrep: NONE`. Formula previews accept `plasterArea`, by default the whole surface.
- `prepPart` (`PLASTER`, `PUTTY`) on `PREP` line components. A surface preparation formula that is the sum of a `plasterArea` part and a `puttyArea` part is reported as two components; otherwise the line keeps a single `PREP` component. Line amounts and totals are unchanged.
- In `cuts()` of a partial renovation the surface preparation is divided between the constructions of a surface by area share: the plaster part among finishes that need plaster, the putty part among finishes that need putty. A plaster layer that is paid for and not in its `existingFrom` is `NEW` and carries the plaster part; otherwise that part goes to the `PREP` layer, or to the finish layer when the template has none.
- Object variables `roomsPlasterWallArea`, `roomsPlasterCeilingArea` and `roomsPuttyCeilingArea`: the area of the walls or ceilings of all rooms whose finishes need plaster or putty. `roomsPuttyWallArea` now honours `surfacePrep` too, so a full renovation skips preparation under finishes that do not need it. `RuleSample.object` accepts the new variables for previews.
- When no selection of a surface absorbs surface preparation, `cuts()` puts the whole amount on the line that carries it instead of splitting it between selections that cannot show it.

### Changed

- Formulas are parsed once per source text and reused across estimates, which makes the replacement search of `cuts()` several times faster.
- `objectVariables(configuration, data)` takes the pricing data (`categories`, `products`, `materialTypes`) instead of the categories.
- Where a surface preparation formula splits into plaster and putty, the carrier line has two `PREP` components told apart by `prepPart` instead of one. Clients that list components should label them by `prepPart`.

### Removed

- `puttyShareOn`: use `prepSharesOn(data, room, surface).putty`.

## [0.9.0] - 2026-11-08

### Added

- `ACCESSORY` line component kind: an accompanying material of a product line, such as underlay or tile glue, split out of the `MATERIAL` component. It carries `coefficientKey`, which `LineComponentSchema` requires for `ACCESSORY` and rejects for other kinds.
- `PricingData.accessories`: optional map from coefficient key to its `{ en, uk }` name. Keys that are not in `coefficients` are ignored.

### Changed

- A material line whose `costFormula` uses a coefficient listed in `accessories` now reports it as a separate `ACCESSORY` component, so the `MATERIAL` component is the product itself (`quantity * price`). Only the accessory coefficients the formula references are used. The engine re-evaluates the formula with those coefficients set to zero and with each one restored on its own; the parts must add up to the full cost, otherwise the line is not split. The rounding remainder goes to the last accessory, and an accessory left at zero is dropped. `amountCents`, `amountUahKopecks` and all totals are unchanged. If the split cannot be computed, the line keeps a single `MATERIAL` component.

## [0.8.0] - 2026-11-07

### Changed

- `PARTIAL` estimates no longer include engineering package items, neither `includedInBase` nor paid ones. The `ENGINEERING` section in `PARTIAL` consists only of options whose `scopes` include `PARTIAL`, so a partial estimate without selected categories has no priced lines. `FULL` is unchanged.

## [0.7.0] - 2026-11-04

### Added

- `RoomSelection.areaShare`: percent (whole, 1 to 100) of the category's surface covered by the selection. Several coverings on the walls or the floor of one room split the area by their shares. A surface where no selection has a share keeps the old behaviour: every covering uses the full area. Once one selection of a surface has a share, all of them must.
- Line errors `AREA_SHARE_NOT_ALLOWED` (share on a ceiling or a category without a surface), `AREA_SHARE_MISSING` and `AREA_SHARE_EXCEEDS_SURFACE` (shares above 100 percent).
- Estimate warning `AREA_SHARE_UNALLOCATED` with `roomClientId`, `surface`, `percent` and `sqm` when the shares of a surface sum to less than 100.
- The `puttyArea` variable for `SURFACE` rules (`FORMULA_PUTTY_AREA_VARIABLE`): the wall area times the share of the wall coverings that need putty; for floor and ceiling the surface area when putty is required there, otherwise 0. Also `RuleSample.puttyArea` for previews, defaulting to `surfaceArea`, or 0 when the sample has `puttyRequired: false`.
- `surfaceShares`, `areaShareOf`, `areaShareError` and `puttyShareOn` in the variables module.

### Changed

- A category's own surface area variable (`wallArea` for walls, `floorArea` for floor) is multiplied by its share in `quantityFormula`, `costFormula` and `laborFormula`. Surface preparation stays on the full area.
- `roomsPuttyWallArea` is the wall area weighted by the share needing putty per room, and `puttyRequired` is `true` when that share is above zero.

## [0.6.0] - 2026-11-03

### Added

- `PricingCategory.requiresPutty`: whether the category needs a puttied base, default `true`, so pricing data without it still parses.
- The `puttyRequired` variable for `SURFACE` rules (`FORMULA_PUTTY_REQUIRED_VARIABLE`): `true` when at least one category selected on the surface has `requiresPutty`, `false` when none does. It is a boolean, so use `puttyRequired ? a : 0`; it does not coerce to a number. It is derived from the room's selections, not from line status, so an unavailable product does not remove putty.
- The `roomsPuttyWallArea` object variable: wall area of the rooms whose wall selections need putty; rooms without wall selections count. Also `RuleSample.object.roomsPuttyWallArea` for previews, defaulting to `roomsWallArea`. `objectVariables` now takes the pricing categories as a second argument.
- `findOptionPriceSourceViolation`: the single check of the option price source rule, used by `PricingOptionSchema`.
- `RuleSample.puttyRequired` for `SURFACE` previews, `true` when omitted.

### Changed

- `PricingOption.priceCents` is nullable. An option has exactly one price source: a number with no `priceCoefficientKeys`, or `null` with at least one key. `PricingDataSchema` rejects both and neither. Consumers must show the option price from the computed line (`unitPriceCents`), not from `priceCents`.

## [0.5.0] - 2026-11-02

### Added

- `Configuration.scope`: `FULL` or `PARTIAL` (`ScopeSchema`, `Scope`), default `FULL`, so configurations and snapshots without it still parse as a full renovation. The `scope` object variable is available to rules of every level.
- `LIVED_IN` finish level and `HALLWAY`, `STORAGE` room types. `roomsCount` is unchanged by the new room types.
- `SURFACE` rule level with a `surface` field (`FLOOR`, `WALLS`, `CEILING`). A surface rule is evaluated once per room and surface in `PARTIAL` estimates. It has no `categoryId` and no quantity formula, and sees the room and object variables plus `surfaceArea`.
- `PricingRule.laborFormula`: an optional labor cost formula on `CATEGORY` and `MATERIAL_TYPE` rules, evaluated in `PARTIAL` estimates only. A missing formula gives a zero labor component and the `LABOR_RATE_MISSING` warning.
- `PricingRule.baseComponent`: marks an `OBJECT` rule as part of the base cost.
- `EstimateLine.components` (`LineComponentSchema`, `LineComponentKindSchema`): `MATERIAL`, `LABOR` and `PREP` components with `ruleId`, `amountCents` and an optional `sharedWithCategoryId`. Both ids are plain strings like other ids, not uuids.
- Object variables `scope`, `roomsFloorArea`, `roomsWallArea`, `roomsPerimeter` and `wetRoomsCount` (bathrooms, kitchens and kitchen-living rooms), and the `surfaceArea` variable for `SURFACE` rules (`FORMULA_SURFACE_AREA_VARIABLE`).
- `FormulaKind` value `labor` for `validateFormula`, and `SURFACE` as a rule level there and in `previewRule`. `RuleSample.surfaceArea` is required for `SURFACE` previews.
- `PricingLimits.missingAreaHintSqm`: the threshold for the new `ROOMS_AREA_BELOW_TOTAL` warning.
- `PricingOption.priceCoefficientKeys`: when not empty, the unit price is the sum of those coefficients in dollars instead of `priceCents`. A missing coefficient gives an `ERROR` line with `UNKNOWN_COEFFICIENT`.
- `PricingOption.scopes`: the renovation scopes an option is available in. An option outside the configuration scope is `UNAVAILABLE` with `OPTION_SCOPE_NOT_ALLOWED`.
- `previewRule` evaluates the optional `laborFormula` of `CATEGORY` and `MATERIAL_TYPE` rules and returns it as `RulePreview.laborCents` (`null` without a labor formula or on error). `totalAreaOf(scope, totalAreaSqm, roomsFloorArea)` is exported next to `objectVariables`.
- Codes `LABOR_RATE_MISSING`, `OPTION_SCOPE_NOT_ALLOWED` and `ROOMS_AREA_BELOW_TOTAL` (`{ missingSqm }`).

### Removed

- `PricingData.baseRates`, `BaseRateSchema` and the `BaseRate` type. The base cost now comes from rules.
- The `BASE_RATE_NOT_FOUND` code.

### Changed

- **Breaking:** `Configuration.totalAreaSqm` is nullable. It is required in `FULL` and must be `null` in `PARTIAL`.
- The `BASE` section is built from `OBJECT` rules with `baseComponent: true`, one line per rule. It is omitted in `PARTIAL`, and `OK` lines with a zero amount are left out. Other `OBJECT` rules stay in the `OBJECT` section.
- A material line amount is the sum of its components, each rounded to whole cents. `FULL` lines have a single `MATERIAL` component.
- In `PARTIAL`, package items with `includedInBase` are skipped, and `totalArea` equals `roomsFloorArea`.
- `checkLimits` checks `totalAreaSqm` in `FULL` only. In `PARTIAL` the balcony area is limited by `limits.totalAreaSqm.max`.
- `ROOMS_AREA_EXCEEDS_TOTAL` and `ROOMS_AREA_BELOW_TOTAL` are produced in `FULL` only.
- `RuleSampleSchema` requires the new object variables in `object`, and `object.totalAreaSqm` is nullable: required in `FULL`, `null` in `PARTIAL`. The preview `totalArea` follows the scope, as in `estimate`.
- A coefficient-based option price that is negative or above the line limit gives an `ERROR` line with `AMOUNT_OUT_OF_RANGE` and no unit price.
- `quantity` is available in `labor` formulas of `CATEGORY` and `MATERIAL_TYPE` rules, and is not allowed in `SURFACE` formulas.

## [0.4.0] - 2026-10-31

### Removed

- The `kitchenType` object parameter: it is no longer part of `Configuration` or the preview input, is no longer a formula variable, and `KitchenTypeSchema` and the `KitchenType` type are no longer exported. Inputs that still send `kitchenType` are accepted and the field is ignored.

## [0.3.0] - 2026-10-30

### Removed

- The `gas` object parameter: it is no longer part of `Configuration` or the preview input and is no longer a formula variable. Inputs that still send `gas` are accepted and the field is ignored.

## [0.2.0] - 2026-10-25

### Added

- `PricingOption.code`: a stable option code (`OptionCode`, currently `HEATED_FLOOR`) or `null`.
- `RoomConfiguration.name`: an optional room name chosen by the user, 1–60 characters after trimming.

### Fixed

- An option with an empty `roomTypeCodes` list now applies to rooms of every type instead of producing a zero quantity and `OPTION_ROOM_TYPE_NOT_ALLOWED` warnings.

## [0.1.0] - 2026-10-21

Initial release.

### Added

- `estimate` builds a renovation cost estimate from a configuration and a pricing data snapshot: base cost, object-level rules, per-room material lines, engineering package and options, additional options, section totals and the grand total.
- `checkLimits` validates a configuration against the pricing limits (total area, balcony area, room count, room sides and height, option quantities).
- Formula language with a safe expression parser: `parse`, `evaluate` and `validateFormula`. Only a whitelist of variables, `coef.*` coefficients and five functions is allowed; there is no `eval`. Parsing is bounded by length, depth and node count.
- `validateFormula` reports errors with positions, type checks and nearest-name suggestions, and returns the coefficient keys a formula uses.
- `previewRule` evaluates a rule against a sample object, room and product and returns the quantity, the amount and the values it used.
- Money helpers `toCents` and `convertCentsToKopecks`: integer USD cents, UAH kopecks by exchange rate with exact integer arithmetic.
- Warnings for incompatible combinations: a product that does not suit a heated floor, an option applied to a room type it does not support, rooms area exceeding the total area, and a missing exchange rate for UAH estimates.
- Zod schemas and inferred types for configuration, pricing data, estimate and rule preview. `zod` ^4 is a peer dependency.
- ESM and CommonJS builds with type declarations.
