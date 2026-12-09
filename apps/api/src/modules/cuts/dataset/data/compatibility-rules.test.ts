import { CompatibilityRuleSchema } from '@roomwise/calc-engine';
import { describe, expect, it } from 'vitest';
import { cutsDataset } from '.';
import { compatibilityRules } from './compatibility-rules';

const RESERVED_LAYER_KEYS = ['gypsum_board', 'suspension_frame'];
const templateLayerKeys = new Set(
  cutsDataset.layerTemplates.flatMap((template) =>
    template.layers.map((layer) => layer.key),
  ),
);

describe('seed compatibility rules', () => {
  it('cover the heating cable, wet room, drywall and suspended ceiling cases', () => {
    expect(compatibilityRules.map((rule) => rule.key)).toEqual([
      'covering_over_heating_cable',
      'moisture_resistant_floor_bathroom',
      'moisture_resistant_walls_bathroom',
      'tile_on_gypsum_board',
      'heavy_covering_on_suspended_ceiling',
    ]);
  });

  it('are enabled problems in a stable order', () => {
    expect(compatibilityRules.map((rule) => rule.sortOrder)).toEqual([
      0, 1, 2, 3, 4,
    ]);
    for (const rule of compatibilityRules) {
      expect(rule.severity).toBe('PROBLEM');
      expect(rule.enabled).toBe(true);
    }
  });

  it('have unique ids and keys', () => {
    expect(new Set(compatibilityRules.map((rule) => rule.id)).size).toBe(
      compatibilityRules.length,
    );
    expect(new Set(compatibilityRules.map((rule) => rule.key)).size).toBe(
      compatibilityRules.length,
    );
  });

  it('parse with the rule schema', () => {
    for (const rule of compatibilityRules) {
      expect(CompatibilityRuleSchema.safeParse(rule).success).toBe(true);
    }
  });

  it('have a message and a tag in both languages', () => {
    for (const rule of compatibilityRules) {
      for (const language of ['uk', 'en'] as const) {
        const { title, text, suggestion } = rule.message[language];
        expect(title.trim()).not.toBe('');
        expect(text.trim()).not.toBe('');
        expect(suggestion.trim()).not.toBe('');
        expect(rule.tag.ok[language].trim()).not.toBe('');
        expect(rule.tag.bad[language].trim()).not.toBe('');
      }
    }
  });

  it('refer to layer keys that a template has or that are reserved', () => {
    const known = new Set([...templateLayerKeys, ...RESERVED_LAYER_KEYS]);
    const unknown = compatibilityRules
      .flatMap((rule) => rule.context.layerKeys ?? [])
      .filter((key) => !known.has(key));

    expect(unknown).toEqual([]);
  });
});
