import type {
  Configuration,
  CutLayer,
  CutSurface,
  Estimate,
  LayerTemplate,
  PricingData,
  PricingProduct,
  RoomConfiguration,
  RoomSelection,
  TemplateLayer,
} from '../schemas';
import { layerStatus } from './status';
import { chooseTemplate, isLayerActive } from './templates';

export interface DraftLayer {
  readonly layer: TemplateLayer;
  readonly status: CutLayer['status'];
}

export interface DraftPrep {
  readonly lineId: string;
  readonly plasterCents: number;
  readonly restCents: number;
}

export interface Draft {
  readonly prep?: DraftPrep;
  readonly room: RoomConfiguration;
  readonly selection: RoomSelection;
  readonly surface: CutSurface;
  readonly product: PricingProduct | undefined;
  readonly layers: DraftLayer[];
}

const CUT_SURFACES: readonly string[] = ['FLOOR', 'WALLS', 'CEILING'];

function isCutSurface(surface: string): surface is CutSurface {
  return CUT_SURFACES.includes(surface);
}

export function draftOf(
  configuration: Configuration,
  data: PricingData,
  room: RoomConfiguration,
  selection: RoomSelection,
  templates: readonly LayerTemplate[],
  estimate?: Estimate,
): Draft | undefined {
  const surface = data.categories.find(
    (category) => category.id === selection.categoryId,
  )?.surface;
  if (surface === undefined || !isCutSurface(surface)) {
    return undefined;
  }
  const product =
    selection.productId === null
      ? undefined
      : data.products.find(
          (item) =>
            item.id === selection.productId &&
            item.categoryId === selection.categoryId,
        );
  const template = chooseTemplate(templates, surface, selection, product);
  if (template === undefined) {
    return undefined;
  }
  const layers = template.layers
    .filter((layer) => isLayerActive(layer, room, configuration, data))
    .map((layer) => ({
      layer,
      status: layerStatus(layer, configuration, estimate),
    }));
  return { room, selection, surface, product, layers };
}

export function draftsOfRoom(
  configuration: Configuration,
  data: PricingData,
  room: RoomConfiguration,
  templates: readonly LayerTemplate[],
  estimate: Estimate,
): Draft[] {
  return room.selections.flatMap((selection) => {
    const draft = draftOf(
      configuration,
      data,
      room,
      selection,
      templates,
      estimate,
    );
    return draft === undefined ? [] : [draft];
  });
}
