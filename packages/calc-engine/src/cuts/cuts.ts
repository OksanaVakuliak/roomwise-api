import { lineId } from '../estimate/line-id';
import type {
  Configuration,
  Construction,
  CutLayer,
  Cuts,
  Estimate,
  EstimateLine,
  LayerBinding,
  PricingData,
  PricingProduct,
  RoomConfiguration,
  TemplateLayer,
} from '../schemas';
import {
  allocateOption,
  type OptionSlot,
  type Priced,
  priceMaterialBindings,
  UNPRICED,
} from './bindings';
import { type Draft, type DraftLayer, draftsOfRoom } from './drafts';
import { withPrep } from './prep';
import { createReplacer } from './replacement';
import { applyRules, evaluateRules, orderedRules } from './rules';
import { includedSources } from './status';
import { optionRooms } from './templates';

type OptionParts = ReadonlyMap<string, ReadonlyMap<Draft, number>>;

function boundOptionId(item: DraftLayer): string | null {
  return item.status === 'NEW' && item.layer.binding.kind === 'OPTION'
    ? item.layer.binding.optionId
    : null;
}

function optionLineOf(
  data: PricingData,
  estimate: Estimate,
  optionId: string,
): EstimateLine | undefined {
  const option = data.options.find((item) => item.id === optionId);
  if (option === undefined) {
    return undefined;
  }
  const id = lineId(option.kind, 'option', option.id);
  const line = estimate.lines.find((item) => item.id === id);
  return line?.status === 'OK' ? line : undefined;
}

function chargedRooms(
  configuration: Configuration,
  data: PricingData,
  optionId: string,
  carrying: readonly Draft[],
): RoomConfiguration[] {
  const rooms = optionRooms(configuration, data, optionId);
  const listed = configuration.options.find(
    (item) => item.optionId === optionId,
  )?.roomClientIds;
  return listed === undefined
    ? rooms.filter((room) => carrying.some((draft) => draft.room === room))
    : rooms;
}

function allocateOptions(
  configuration: Configuration,
  drafts: readonly Draft[],
  data: PricingData,
  estimate: Estimate,
): OptionParts {
  const optionIds = new Set(
    drafts.flatMap((draft) => draft.layers.map(boundOptionId)),
  );
  const result = new Map<string, Map<Draft, number>>();
  for (const optionId of optionIds) {
    const option = data.options.find((item) => item.id === optionId);
    const line =
      optionId === null ? undefined : optionLineOf(data, estimate, optionId);
    if (optionId === null || option === undefined || line === undefined) {
      continue;
    }
    const bound = drafts.filter((draft) =>
      draft.layers.some((item) => boundOptionId(item) === optionId),
    );
    const carrying = drafts.filter((draft) =>
      draft.layers.some(
        (item) =>
          item.layer.binding.kind === 'OPTION' &&
          item.layer.binding.optionId === optionId,
      ),
    );
    const slots: OptionSlot[] = carrying.map((draft) => ({
      room: draft.room,
      share: draft.selection.areaShare ?? 100,
    }));
    const parts = allocateOption(
      option,
      line.amountCents,
      chargedRooms(configuration, data, option.id, carrying),
      slots,
    );
    result.set(
      optionId,
      new Map(
        carrying.flatMap((draft, index) => {
          const part = parts[index];
          return part === null || part === undefined || !bound.includes(draft)
            ? []
            : [[draft, part]];
        }),
      ),
    );
  }
  return result;
}

function thicknessOf(
  layer: TemplateLayer,
  product: PricingProduct | undefined,
): number | null {
  return layer.binding.kind === 'FINISH'
    ? (product?.thicknessMm ?? null)
    : (layer.thicknessMm ?? null);
}

function thicknessSummary(
  layers: readonly { role: CutLayer['role']; thicknessMm: number | null }[],
) {
  const stacked = layers.filter((layer) => layer.role === 'LAYER');
  const total = stacked.reduce(
    (sum, layer) => sum + (layer.thicknessMm ?? 0),
    0,
  );
  return {
    totalThicknessMm: Math.round(total * 10) / 10,
    thicknessKnown: stacked.every((layer) => layer.thicknessMm !== null),
  };
}

function bindingIfNew(item: DraftLayer): LayerBinding | null {
  return item.status === 'NEW' ? item.layer.binding : null;
}

function pricedLayer(
  item: DraftLayer,
  draft: Draft,
  material: Priced,
  parts: OptionParts,
  claimedOptions: Set<string>,
  estimate: Estimate,
  data: PricingData,
): Priced {
  if (item.status === 'INCLUDED') {
    return {
      amountCents: null,
      sources: includedSources(item.layer, estimate),
    };
  }
  if (item.status === 'EXISTING') {
    return { amountCents: 0, sources: [] };
  }
  const optionId = boundOptionId(item);
  if (optionId === null) {
    return material;
  }
  const part = parts.get(optionId)?.get(draft);
  const option = data.options.find((entry) => entry.id === optionId);
  if (
    part === undefined ||
    option === undefined ||
    claimedOptions.has(optionId)
  ) {
    return UNPRICED;
  }
  claimedOptions.add(optionId);
  return {
    amountCents: part,
    sources: [{ lineId: lineId(option.kind, 'option', option.id) }],
  };
}

function constructionOf(
  draft: Draft,
  data: PricingData,
  estimate: Estimate,
  parts: OptionParts,
): Construction {
  const materialLine = estimate.lines.find(
    (line) =>
      line.id ===
      lineId('MATERIALS', draft.room.clientId, draft.selection.categoryId),
  );
  const materials = priceMaterialBindings(
    materialLine,
    draft.layers.map(bindingIfNew),
    draft.prep,
  );
  const claimedOptions = new Set<string>();
  const layers = draft.layers.map((item, index): CutLayer => {
    const priced = pricedLayer(
      item,
      draft,
      materials[index] ?? UNPRICED,
      parts,
      claimedOptions,
      estimate,
      data,
    );
    return {
      key: item.layer.key,
      name: item.layer.name,
      hatch: item.layer.hatch,
      thicknessMm: thicknessOf(item.layer, draft.product),
      role: item.layer.role,
      status: item.status,
      amountCents: priced.amountCents,
      sources: priced.sources,
      revision: null,
    };
  });
  return {
    surface: draft.surface,
    categoryId: draft.selection.categoryId,
    productId: draft.selection.productId,
    areaShare: draft.selection.areaShare ?? null,
    ...thicknessSummary(layers),
    layers,
    remarks: [],
    hints: [],
  };
}

export function cuts(
  configuration: Configuration,
  data: PricingData,
  estimate: Estimate,
): Cuts {
  const templates = data.layerTemplates ?? [];
  const draftsByRoom = withPrep(
    configuration,
    configuration.rooms.map((room) =>
      draftsOfRoom(configuration, data, room, templates, estimate),
    ),
    data,
    estimate,
  );
  const parts = allocateOptions(
    configuration,
    draftsByRoom.flat(),
    data,
    estimate,
  );
  const rules = orderedRules(data);
  const replace = createReplacer(configuration, data, rules);
  return {
    rooms: configuration.rooms.map((room, index) => ({
      roomClientId: room.clientId,
      constructions: (draftsByRoom[index] ?? []).map((draft) =>
        applyRules(
          constructionOf(draft, data, estimate, parts),
          draft,
          evaluateRules(draft, rules, configuration, data),
          replace,
        ),
      ),
    })),
  };
}
