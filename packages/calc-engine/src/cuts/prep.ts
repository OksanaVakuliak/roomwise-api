import { lineId } from '../estimate/line-id';
import type {
  Configuration,
  Estimate,
  EstimateLine,
  LineComponent,
  PricingData,
} from '../schemas';
import { selectionPrep } from '../variables';
import { allocateByWeight } from './bindings';
import type { Draft, DraftPrep } from './drafts';

interface Carried {
  readonly draft: Draft;
  readonly line: EstimateLine;
}

function materialLineOf(
  draft: Draft,
  estimate: Estimate,
): EstimateLine | undefined {
  const id = lineId(
    'MATERIALS',
    draft.room.clientId,
    draft.selection.categoryId,
  );
  const line = estimate.lines.find((item) => item.id === id);
  return line?.status === 'OK' ? line : undefined;
}

function prepCents(
  components: readonly LineComponent[],
  part: LineComponent['prepPart'],
): number {
  return components
    .filter((item) => item.kind === 'PREP' && item.prepPart === part)
    .reduce((sum, item) => sum + item.amountCents, 0);
}

function allocate(
  amountCents: number,
  weights: readonly number[],
  fallback: readonly number[],
): number[] {
  if (amountCents === 0) {
    return weights.map(() => 0);
  }
  return allocateByWeight(
    amountCents,
    weights.some((weight) => weight > 0) ? weights : fallback,
  );
}

function groupBySurface(
  drafts: readonly Draft[],
  estimate: Estimate,
): Carried[][] {
  const groups = new Map<string, Carried[]>();
  for (const draft of drafts) {
    const line = materialLineOf(draft, estimate);
    if (line !== undefined) {
      const key = `${draft.room.clientId}:${draft.surface}`;
      groups.set(key, [...(groups.get(key) ?? []), { draft, line }]);
    }
  }
  return [...groups.values()];
}

function allocateGroup(group: readonly Carried[], data: PricingData) {
  const components = group.flatMap((item) => item.line.components ?? []);
  const carrier = group.find((item) =>
    item.line.components?.some(
      (component) =>
        component.kind === 'PREP' &&
        component.sharedWithCategoryId === undefined,
    ),
  );
  if (carrier === undefined) {
    return [];
  }
  const preps = group.map((item) =>
    selectionPrep(data, item.draft.room, item.draft.selection),
  );
  const shares = preps.map((item) => item.share);
  const plaster = allocate(
    prepCents(components, 'PLASTER'),
    preps.map((item) => (item.plaster ? item.share : 0)),
    shares,
  );
  const putty = allocate(
    prepCents(components, 'PUTTY'),
    preps.map((item) => (item.putty ? item.share : 0)),
    shares,
  );
  const other = allocate(prepCents(components, undefined), shares, shares);
  return group.map((item, index): [Draft, DraftPrep] => [
    item.draft,
    {
      lineId: carrier.line.id,
      plasterCents: plaster[index] ?? 0,
      restCents: (putty[index] ?? 0) + (other[index] ?? 0),
    },
  ]);
}

function promotePlaster(
  draft: Draft,
  prep: DraftPrep,
  configuration: Configuration,
): Draft {
  const index = draft.layers.findIndex(
    (item) => item.layer.binding.kind === 'BASE',
  );
  const base = draft.layers[index];
  if (
    base === undefined ||
    configuration.scope !== 'PARTIAL' ||
    prep.plasterCents === 0 ||
    base.status !== 'EXISTING' ||
    base.layer.existingFrom.includes(configuration.finishLevel)
  ) {
    return { ...draft, prep };
  }
  const layers = draft.layers.map((item, position) =>
    position === index ? { ...item, status: 'NEW' as const } : item,
  );
  return { ...draft, layers, prep };
}

export function withPrep(
  configuration: Configuration,
  draftsByRoom: readonly (readonly Draft[])[],
  data: PricingData,
  estimate: Estimate,
): Draft[][] {
  const preps = new Map(
    groupBySurface(draftsByRoom.flat(), estimate).flatMap((group) =>
      allocateGroup(group, data),
    ),
  );
  return draftsByRoom.map((drafts) =>
    drafts.map((draft) => {
      const prep = preps.get(draft);
      return prep === undefined
        ? draft
        : promotePlaster(draft, prep, configuration);
    }),
  );
}
