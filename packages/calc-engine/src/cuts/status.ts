import type {
  Configuration,
  CutLayerSource,
  CutLayerStatus,
  Estimate,
  TemplateLayer,
} from '../schemas';

export function layerStatus(
  layer: TemplateLayer,
  configuration: Configuration,
): CutLayerStatus {
  const base = layer.binding.kind === 'BASE';
  if (base && configuration.scope === 'FULL') {
    return 'INCLUDED';
  }
  if (
    layer.existingFrom.includes(configuration.finishLevel) ||
    (base && configuration.scope === 'PARTIAL')
  ) {
    return 'EXISTING';
  }
  return 'NEW';
}

export function includedSources(
  layer: TemplateLayer,
  estimate: Estimate,
): CutLayerSource[] {
  if (layer.binding.kind !== 'BASE') {
    return [];
  }
  const id = `BASE:${layer.binding.ruleId}`;
  return estimate.lines.some((line) => line.id === id) ? [{ lineId: id }] : [];
}
