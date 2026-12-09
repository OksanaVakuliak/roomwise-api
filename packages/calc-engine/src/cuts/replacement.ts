import { estimate } from '../estimate';
import { lineId } from '../estimate/line-id';
import type {
  CompatibilityRule,
  Configuration,
  PricingData,
  RoomConfiguration,
} from '../schemas';
import { type Draft, draftOf } from './drafts';
import { attributeOf, evaluateRules, hasProblem, type Replace } from './rules';

function singleRoom(
  configuration: Configuration,
  room: RoomConfiguration,
): Configuration {
  return { ...configuration, rooms: [room] };
}

export function createReplacer(
  configuration: Configuration,
  data: PricingData,
  rules: readonly CompatibilityRule[],
): Replace {
  const templates = data.layerTemplates ?? [];
  const totals = new Map<RoomConfiguration, number>();
  const currentTotal = (room: RoomConfiguration): number => {
    const known = totals.get(room);
    if (known !== undefined) {
      return known;
    }
    const total = estimate(singleRoom(configuration, room), data).totals
      .usdCents;
    totals.set(room, total);
    return total;
  };
  return (draft: Draft) => {
    const { room, selection } = draft;
    const fired = evaluateRules(draft, rules, configuration, data)
      .filter((item) => item.fired && item.rule.severity === 'PROBLEM')
      .map((item) => item.rule);
    const materialsId = lineId(
      'MATERIALS',
      room.clientId,
      selection.categoryId,
    );
    let best: { productId: string; deltaCents: number } | undefined;
    for (const candidate of data.products) {
      if (
        candidate.categoryId !== selection.categoryId ||
        !candidate.available ||
        candidate.id === selection.productId ||
        fired.some(
          (rule) =>
            attributeOf(candidate, rule.requires.attribute) === undefined,
        )
      ) {
        continue;
      }
      const swapped = { ...selection, productId: candidate.id };
      const swappedDraft = draftOf(
        configuration,
        data,
        room,
        swapped,
        templates,
      );
      if (
        swappedDraft === undefined ||
        hasProblem(evaluateRules(swappedDraft, rules, configuration, data))
      ) {
        continue;
      }
      const replaced = {
        ...room,
        selections: room.selections.map((item) =>
          item === selection ? swapped : item,
        ),
      };
      const result = estimate(singleRoom(configuration, replaced), data);
      const line = result.lines.find((item) => item.id === materialsId);
      if (line?.status !== 'OK') {
        continue;
      }
      const deltaCents = result.totals.usdCents - currentTotal(room);
      if (
        best === undefined ||
        Math.abs(deltaCents) < Math.abs(best.deltaCents)
      ) {
        best = { productId: candidate.id, deltaCents };
      }
    }
    return best;
  };
}
