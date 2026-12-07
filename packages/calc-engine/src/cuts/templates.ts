import type {
  Configuration,
  CutSurface,
  LayerTemplate,
  PricingProduct,
  RoomConfiguration,
  RoomSelection,
  TemplateLayer,
} from '../schemas';

export function chooseTemplate(
  templates: readonly LayerTemplate[],
  surface: CutSurface,
  selection: RoomSelection,
  product: PricingProduct | undefined,
): LayerTemplate | undefined {
  const candidates = templates.filter(
    (template) => template.surface === surface,
  );
  const byMaterialType =
    product === undefined
      ? undefined
      : candidates.find(
          (template) => template.materialTypeId === product.materialTypeId,
        );
  return (
    byMaterialType ??
    candidates.find(
      (template) => template.categoryId === selection.categoryId,
    ) ??
    candidates.find(
      (template) =>
        template.categoryId === null && template.materialTypeId === null,
    )
  );
}

function optionAppliesToRoom(
  configuration: Configuration,
  optionId: string,
  room: RoomConfiguration,
): boolean {
  const selection = configuration.options.find(
    (item) => item.optionId === optionId,
  );
  return (
    selection !== undefined &&
    (selection.roomClientIds === undefined ||
      selection.roomClientIds.includes(room.clientId))
  );
}

export function isLayerActive(
  layer: TemplateLayer,
  room: RoomConfiguration,
  configuration: Configuration,
): boolean {
  const { when } = layer;
  if (when === undefined) {
    return true;
  }
  if (when.heatedFloor === true && !room.heatedFloor) {
    return false;
  }
  return (
    when.optionId === undefined ||
    optionAppliesToRoom(configuration, when.optionId, room)
  );
}
