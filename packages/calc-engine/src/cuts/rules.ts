import type {
  CompatAttribute,
  CompatibilityRule,
  Configuration,
  Construction,
  PricingData,
  PricingProduct,
  Remark,
} from '../schemas';
import { selectionPrep } from '../variables';
import { type Draft, type DraftLayer, draftOf } from './drafts';
import { optionRooms } from './templates';

export interface RuleResult {
  readonly rule: CompatibilityRule;
  readonly fired: boolean;
}

export interface LayerMark {
  readonly layerKey: string;
  readonly rules: readonly CompatibilityRule[];
}

export type Replace = (draft: Draft) => Remark['replacement'];

function compareText(left: string, right: string): number {
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
}

export function orderedRules(data: PricingData): CompatibilityRule[] {
  return [...(data.compatibilityRules ?? [])].sort(
    (left, right) =>
      left.sortOrder - right.sortOrder || compareText(left.key, right.key),
  );
}

function finishLayerOf(draft: Draft): DraftLayer | undefined {
  return draft.layers.find((item) => item.layer.binding.kind === 'FINISH');
}

function matchesSubject(
  rule: CompatibilityRule,
  draft: Draft,
  product: PricingProduct,
): boolean {
  const { subject } = rule;
  return (
    subject.surface === draft.surface &&
    (subject.categoryId === undefined ||
      subject.categoryId === draft.selection.categoryId) &&
    (subject.materialTypeId === undefined ||
      subject.materialTypeId === product.materialTypeId)
  );
}

function hasSurfaceLayer(
  keys: readonly string[],
  draft: Draft,
  configuration: Configuration,
  data: PricingData,
): boolean {
  const templates = data.layerTemplates ?? [];
  const siblings = draft.room.selections
    .filter(
      (selection) =>
        selection.productId !== null &&
        selection.categoryId !== draft.selection.categoryId &&
        selectionPrep(data, draft.room, selection).share > 0,
    )
    .flatMap((selection) => {
      const sibling = draftOf(
        configuration,
        data,
        draft.room,
        selection,
        templates,
      );
      return sibling === undefined ? [] : [sibling];
    })
    .filter((sibling) => sibling.surface === draft.surface);
  return [draft, ...siblings].some((item) =>
    item.layers.some((entry) => keys.includes(entry.layer.key)),
  );
}

function matchesContext(
  rule: CompatibilityRule,
  draft: Draft,
  configuration: Configuration,
  data: PricingData,
): boolean {
  const { context } = rule;
  const { room } = draft;
  return (
    (context.heatedFloor === undefined || room.heatedFloor) &&
    (context.roomTypeCodes === undefined ||
      context.roomTypeCodes.includes(room.roomTypeCode)) &&
    (context.layerKeys === undefined ||
      draft.layers.some((item) =>
        context.layerKeys?.includes(item.layer.key),
      )) &&
    (context.surfaceLayerKeys === undefined ||
      hasSurfaceLayer(context.surfaceLayerKeys, draft, configuration, data)) &&
    (context.optionIds === undefined ||
      context.optionIds.some((optionId) =>
        optionRooms(configuration, data, optionId).includes(room),
      ))
  );
}

export function attributeOf(
  product: PricingProduct,
  attribute: CompatAttribute,
): boolean | number | undefined {
  return (
    product.attributes?.[attribute] ??
    (attribute === 'heatedFloorCompatible'
      ? product.heatedFloorCompatible
      : undefined)
  );
}

function isViolated(rule: CompatibilityRule, product: PricingProduct): boolean {
  const { attribute, equals, max } = rule.requires;
  const value = attributeOf(product, attribute);
  if (equals !== undefined) {
    return value !== equals;
  }
  return max !== undefined && typeof value === 'number' && value > max;
}

export function evaluateRules(
  draft: Draft,
  rules: readonly CompatibilityRule[],
  configuration: Configuration,
  data: PricingData,
): RuleResult[] {
  const { product } = draft;
  if (
    draft.selection.productId === null ||
    product === undefined ||
    finishLayerOf(draft) === undefined
  ) {
    return [];
  }
  return rules
    .filter(
      (rule) =>
        attributeOf(product, rule.requires.attribute) !== undefined &&
        matchesSubject(rule, draft, product) &&
        matchesContext(rule, draft, configuration, data),
    )
    .map((rule) => ({ rule, fired: isViolated(rule, product) }));
}

export function hasProblem(results: readonly RuleResult[]): boolean {
  return results.some((item) => item.fired && item.rule.severity === 'PROBLEM');
}

export function numberRemarks(
  layerKeys: readonly string[],
  marks: readonly LayerMark[],
): Remark[] {
  return layerKeys
    .flatMap((layerKey) => marks.filter((mark) => mark.layerKey === layerKey))
    .map((mark, index) => ({
      number: index + 1,
      layerKey: mark.layerKey,
      ruleIds: mark.rules.map((rule) => rule.id),
      severity: 'PROBLEM',
      messages: mark.rules.map((rule) => rule.message),
    }));
}

export function applyRules(
  construction: Construction,
  draft: Draft,
  results: readonly RuleResult[],
  replace: Replace,
): Construction {
  const finish = finishLayerOf(draft);
  const fired = results.filter((item) => item.fired).map((item) => item.rule);
  if (finish === undefined || fired.length === 0) {
    return construction;
  }
  const layerKey = finish.layer.key;
  const problems = fired.filter((rule) => rule.severity === 'PROBLEM');
  const marks = problems.length === 0 ? [] : [{ layerKey, rules: problems }];
  const replacement = marks.length === 0 ? undefined : replace(draft);
  const remarks = numberRemarks(
    construction.layers.map((item) => item.key),
    marks,
  ).map((remark) =>
    replacement === undefined ? remark : { ...remark, replacement },
  );
  return {
    ...construction,
    layers: construction.layers.map((item) => {
      const remark = remarks.find((entry) => entry.layerKey === item.key);
      return remark === undefined
        ? item
        : { ...item, status: 'PROBLEM', revision: remark.number };
    }),
    remarks,
    hints: fired
      .filter((rule) => rule.severity === 'HINT')
      .map((rule) => ({ ruleId: rule.id, layerKey, message: rule.message })),
  };
}
