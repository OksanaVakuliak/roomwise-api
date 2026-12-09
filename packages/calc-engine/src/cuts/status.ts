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

function isCharged(ruleId: string, estimate: Estimate | undefined): boolean {
  const id = `BASE:${ruleId}`;
  return (
    estimate === undefined ||
    estimate.lines.some((line) => line.id === id && line.status === 'OK')
  );
}

export function layerStatus(
  layer: TemplateLayer,
  configuration: Configuration,
  estimate?: Estimate,
): CutLayerStatus {
  const base = layer.binding.kind === 'BASE';
  const ruleId = includedRuleId(layer, configuration);
  if (
    ruleId !== null &&
    configuration.scope === 'FULL' &&
    isCharged(ruleId, estimate)
  ) {
    return 'INCLUDED';
  }
  if (ruleId !== null && configuration.scope === 'FULL') {
    return 'EXISTING';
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
  return estimate.lines.some((line) => line.id === id && line.status === 'OK')
    ? [{ lineId: id }]
    : [];
}
