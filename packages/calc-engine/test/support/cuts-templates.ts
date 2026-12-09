import type { LayerBinding, LayerTemplate, TemplateLayer } from '../../src';

export const name = { en: 'Layer', uk: 'Шар' };

export const layer = (
  key: string,
  binding: LayerBinding,
  overrides: Partial<TemplateLayer> = {},
): TemplateLayer => ({
  key,
  name,
  hatch: 'wood',
  thicknessMm: 5,
  binding,
  existingFrom: [],
  role: 'LAYER',
  ...overrides,
});

export const finish = (key = 'finish'): TemplateLayer => ({
  key,
  name,
  hatch: 'tile',
  binding: { kind: 'FINISH' },
  existingFrom: [],
  role: 'LAYER',
});

export const template = (
  id: string,
  layers: TemplateLayer[],
  overrides: Partial<LayerTemplate> = {},
): LayerTemplate => ({
  id,
  surface: 'FLOOR',
  categoryId: null,
  materialTypeId: null,
  name,
  layers,
  ...overrides,
});
