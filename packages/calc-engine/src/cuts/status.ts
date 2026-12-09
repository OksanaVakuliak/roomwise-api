import type {
  Configuration,
  CutLayerSource,
  CutLayerStatus,
  Estimate,
  TemplateLayer,
} from '../schemas';

function includedRuleId(
  layer: TemplateLayer,
  configuration: Pick<Configuration, 'scope'>,
): string | null {
  const { binding } = layer;
  if (binding.kind === 'BASE') {
    return binding.ruleId;
  }
  if (
    binding.kind === 'PREP' &&
    binding.ruleId !== undefined &&
    configuration.scope === 'FULL'
  ) {
    return binding.ruleId;
  }
  return null;
}

export function layerStatus(
  layer: TemplateLayer,
  configuration: Configuration,
): CutLayerStatus {
  const base = layer.binding.kind === 'BASE';
  if (
    includedRuleId(layer, configuration) !== null &&
    configuration.scope === 'FULL'
  ) {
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
  const ruleId = includedRuleId(layer, { scope: 'FULL' });
  if (ruleId === null) {
    return [];
  }
  const id = `BASE:${ruleId}`;
  return estimate.lines.some((line) => line.id === id) ? [{ lineId: id }] : [];
}
