import type {
  Configuration,
  CutSurface,
  LayerTemplate,
  PricingData,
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

export function optionRooms(
  configuration: Configuration,
  data: PricingData,
  optionId: string,
): RoomConfiguration[] {
  const selection = configuration.options.find(
    (item) => item.optionId === optionId,
  );
  const option = data.options.find((item) => item.id === optionId);
  if (
    selection === undefined ||
    option === undefined ||
    !option.available ||
    !option.scopes.includes(configuration.scope)
  ) {
    return [];
  }
  const projectWide =
    selection.roomClientIds === undefined &&
    (option.unit === 'PIECE' || option.unit === 'PROJECT');
  return configuration.rooms.filter(
    (room) =>
      (projectWide ||
        selection.roomClientIds?.includes(room.clientId) === true) &&
      (option.roomTypeCodes.length === 0 ||
        option.roomTypeCodes.includes(room.roomTypeCode)),
  );
}

export function isLayerActive(
  layer: TemplateLayer,
  room: RoomConfiguration,
  configuration: Configuration,
  data: PricingData,
): boolean {
  const { binding, when } = layer;
  const appliesTo = (optionId: string) =>
    optionRooms(configuration, data, optionId).includes(room);
  return (
    (binding.kind !== 'OPTION' || appliesTo(binding.optionId)) &&
    (when?.heatedFloor === undefined ||
      when.heatedFloor === room.heatedFloor) &&
    (when?.optionId === undefined || appliesTo(when.optionId))
  );
}
