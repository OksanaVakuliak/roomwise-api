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
  carrierIndex: number,
  ...candidates: (readonly number[])[]
): number[] {
  const weights = candidates.find((list) => list.some((weight) => weight > 0));
  const size = candidates[0]?.length ?? 0;
  if (weights === undefined || amountCents === 0) {
    return Array.from({ length: size }, (_, index) =>
      index === carrierIndex ? amountCents : 0,
    );
  }
  return allocateByWeight(amountCents, weights);
}

function absorbsPrep(draft: Draft): boolean {
  return draft.layers.some(
    (item) =>
      item.status === 'NEW' &&
      (item.layer.binding.kind === 'FINISH' ||
        item.layer.binding.kind === 'PREP'),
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
  const carrierIndex = group.findIndex((item) =>
    item.line.components?.some(
      (component) =>
        component.kind === 'PREP' &&
        component.sharedWithCategoryId === undefined,
    ),
  );
  const carrier = group[carrierIndex];
  if (carrier === undefined) {
    return [];
  }
  const preps = group.map((item) =>
    selectionPrep(data, item.draft.room, item.draft.selection),
  );
  const all = preps.map((item) => item.share);
  const shares = group.map((item, index) =>
    absorbsPrep(item.draft) ? (all[index] ?? 0) : 0,
  );
  const needing = (flag: 'plaster' | 'putty') =>
    preps.map((item, index) => (item[flag] ? (shares[index] ?? 0) : 0));
  const plaster = allocate(
    prepCents(components, 'PLASTER'),
    carrierIndex,
    needing('plaster'),
    shares,
  );
  const putty = allocate(
    prepCents(components, 'PUTTY'),
    carrierIndex,
    needing('putty'),
    shares,
  );
  const other = allocate(
    prepCents(components, undefined),
    carrierIndex,
    shares,
  );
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
