import type { Configuration, PricingData } from '../schemas';
import { draftOf } from './drafts';
import { evaluateRules, orderedRules } from './rules';

export interface CardTag {
  kind: 'ok' | 'bad';
  ruleId: string;
}

export function cardTags(
  input: { categoryId: string; roomClientId: string },
  configuration: Configuration,
  data: PricingData,
): Record<string, CardTag[]> {
  const room = configuration.rooms.find(
    (item) => item.clientId === input.roomClientId,
  );
  if (room === undefined) {
    return {};
  }
  const templates = data.layerTemplates ?? [];
  const rules = orderedRules(data);
  const current = room.selections.find(
    (item) => item.categoryId === input.categoryId,
  );
  const tags: Record<string, CardTag[]> = {};
  for (const product of data.products) {
    if (product.categoryId !== input.categoryId || !product.available) {
      continue;
    }
    const draft = draftOf(
      configuration,
      data,
      room,
      { ...current, categoryId: input.categoryId, productId: product.id },
      templates,
    );
    tags[product.id] =
      draft === undefined
        ? []
        : evaluateRules(draft, rules, configuration, data)
            .filter((item) => item.rule.severity === 'PROBLEM')
            .map((item) => ({
              kind: item.fired ? 'bad' : 'ok',
              ruleId: item.rule.id,
            }));
  }
  return tags;
}
