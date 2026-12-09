import { estimate } from '../estimate';
import type {
  CompatibilityRule,
  Configuration,
  PricingData,
  RoomConfiguration,
} from '../schemas';
import { type Draft, draftOf } from './drafts';
import { evaluateRules, hasProblem, type Replace } from './rules';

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
    let best: { productId: string; deltaCents: number } | undefined;
    for (const candidate of data.products) {
      if (
        candidate.categoryId !== selection.categoryId ||
        !candidate.available ||
        candidate.id === selection.productId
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
      const deltaCents =
        estimate(singleRoom(configuration, replaced), data).totals.usdCents -
        currentTotal(room);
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
