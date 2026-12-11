import type { TemplateLayer } from '@roomwise/calc-engine';
import { describe, expect, it } from 'vitest';
import {
  CoefficientGroup,
  SurfaceKind,
} from '../../../../generated/prisma/enums';
import { catalogDataset } from '../../../catalog/dataset/data';
import { categoryIds } from '../../../catalog/dataset/data/categories';
import { materialTypeIds } from '../../../catalog/dataset/data/material-types';
import { optionIds } from '../../../catalog/dataset/data/options';
import { pricingDataset } from '../../../pricing/dataset/data';
import { cutsDataset } from '.';

const FLOOR_CATEGORY_IDS: string[] = [
  categoryIds.floorCovering,
  categoryIds.floorTile,
];
const SURFACE_CATEGORY_IDS: string[] = [
  categoryIds.wallPaint,
  categoryIds.wallpaper,
  categoryIds.wallTile,
  categoryIds.ceilingFinish,
];
const floorTemplates = cutsDataset.layerTemplates.filter(
  (template) => template.surface === SurfaceKind.FLOOR,
);
const wallTemplates = cutsDataset.layerTemplates.filter(
  (template) => template.surface === SurfaceKind.WALLS,
);
const ceilingTemplates = cutsDataset.layerTemplates.filter(
  (template) => template.surface === SurfaceKind.CEILING,
);
const optionIdSet = new Set(catalogDataset.options.map((item) => item.id));
const layerKeysOf = (template: { layers: { key: string }[] }) =>
  template.layers.map((layer) => layer.key);
const materialTypeIdSet = new Set(
  catalogDataset.materialTypes.map((item) => item.id),
);
const categoryIdSet = new Set(catalogDataset.categories.map((item) => item.id));
const baseRuleIds = new Set(
  pricingDataset.rules
    .filter((rule) => rule.baseComponent)
    .map((rule) => rule.id),
);
const accessoryKeys = new Set(
  pricingDataset.coefficients
    .filter(
      (coefficient) => coefficient.group === CoefficientGroup.MATERIAL_EXTRA,
    )
    .map((coefficient) => coefficient.key),
);

describe('seed layer templates', () => {
  it('cover laminate, parquet, vinyl, carpet and tile floors', () => {
    const targets = floorTemplates.map(
      (template) => template.materialTypeId ?? template.categoryId,
    );

    expect(targets.sort()).toEqual(
      [
        materialTypeIds.laminate,
        materialTypeIds.parquet,
        materialTypeIds.vinyl,
        materialTypeIds.carpet,
        categoryIds.floorTile,
      ].sort(),
    );
  });

  it('target existing material types and categories', () => {
    for (const template of cutsDataset.layerTemplates) {
      if (template.materialTypeId !== null) {
        expect(materialTypeIdSet.has(template.materialTypeId)).toBe(true);
      }
      if (template.categoryId !== null) {
        expect(categoryIdSet.has(template.categoryId)).toBe(true);
      }
    }
  });

  it('bind layers to existing base rules and accessory coefficients', () => {
    for (const { layers } of cutsDataset.layerTemplates) {
      for (const { binding } of layers) {
        if (
          (binding.kind === 'BASE' || binding.kind === 'PREP') &&
          binding.ruleId !== undefined
        ) {
          expect(baseRuleIds.has(binding.ruleId)).toBe(true);
        }
        if (binding.kind === 'ACCESSORY') {
          expect(accessoryKeys.has(binding.coefficientKey)).toBe(true);
        }
      }
    }
  });

  it('put a heating cable bound to the heated floor option above the primer', () => {
    for (const { layers } of floorTemplates) {
      const keys = layers.map((layer) => layer.key);
      const cable = layers[keys.indexOf('heating_cable')];

      expect(keys.indexOf('heating_cable')).toBe(keys.indexOf('primer') - 1);
      expect(cable).toMatchObject({
        hatch: 'cable',
        thicknessMm: 3,
        role: 'INSERT',
        binding: { kind: 'OPTION', optionId: optionIds.heatedFloor },
        when: { heatedFloor: true },
      });
    }
  });

  it('give the tile floor a glue for cold and one for heated rooms', () => {
    const tile = cutsDataset.layerTemplates.find(
      (template) => template.categoryId === categoryIds.floorTile,
    );
    const glues = (tile?.layers ?? []).filter((layer) =>
      layer.key.startsWith('glue'),
    );

    expect(glues).toMatchObject([
      {
        key: 'glue',
        binding: { kind: 'ACCESSORY', coefficientKey: 'tile_glue' },
        when: { heatedFloor: false },
      },
      {
        key: 'glue_heated',
        binding: { kind: 'ACCESSORY', coefficientKey: 'tile_glue_heated' },
        when: { heatedFloor: true },
      },
    ]);
  });

  it('cover paint, wallpaper, decorative plaster, tile and gypsum board walls', () => {
    const targets = wallTemplates.map(
      (template) => template.materialTypeId ?? template.categoryId,
    );

    expect(targets.sort()).toEqual(
      [
        categoryIds.wallPaint,
        categoryIds.wallpaper,
        materialTypeIds.decorativePlaster,
        categoryIds.wallTile,
        materialTypeIds.gypsumBoard,
      ].sort(),
    );
  });

  it('cover paint, stretch, gypsum board and panel ceilings', () => {
    const targets = ceilingTemplates.map((template) => template.materialTypeId);

    expect(targets.sort()).toEqual(
      [
        materialTypeIds.paint,
        materialTypeIds.stretchCeiling,
        materialTypeIds.gypsumBoard,
        materialTypeIds.mdf,
      ].sort(),
    );
  });

  it('have unique ids and unique layer keys in every template', () => {
    const { layerTemplates } = cutsDataset;

    expect(new Set(layerTemplates.map((item) => item.id)).size).toBe(
      layerTemplates.length,
    );
    for (const template of layerTemplates) {
      const keys = layerKeysOf(template);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });

  it('have one template per surface and target', () => {
    const targets = cutsDataset.layerTemplates.map(
      (template) =>
        `${template.surface}:${template.categoryId}:${template.materialTypeId}`,
    );

    expect(new Set(targets).size).toBe(targets.length);
  });

  it('reference existing options', () => {
    for (const { layers } of cutsDataset.layerTemplates) {
      for (const { binding, when } of layers) {
        if (binding.kind === 'OPTION') {
          expect(optionIdSet.has(binding.optionId)).toBe(true);
        }
        if (when?.optionId !== undefined) {
          expect(optionIdSet.has(when.optionId)).toBe(true);
        }
      }
    }
  });

  it('list the wall paint layers from the paint down to the wall base', () => {
    const paint = wallTemplates.find(
      (template) => template.categoryId === categoryIds.wallPaint,
    );

    expect(layerKeysOf(paint ?? { layers: [] })).toEqual([
      'covering',
      'putty',
      'wiring_chase',
      'wall_pipes',
      'plaster',
      'wall_base',
    ]);
  });

  it('place option inserts in every wall, floor and ceiling template', () => {
    const insertOptionIds = (template: { layers: TemplateLayer[] }) =>
      new Set(
        template.layers.flatMap((layer) =>
          layer.role === 'INSERT' && layer.binding.kind === 'OPTION'
            ? [layer.binding.optionId]
            : [],
        ),
      );

    for (const template of wallTemplates) {
      expect(insertOptionIds(template)).toEqual(
        new Set([optionIds.replaceElectrics, optionIds.replacePipes]),
      );
    }
    for (const template of floorTemplates) {
      expect(insertOptionIds(template)).toEqual(
        new Set([optionIds.heatedFloor, optionIds.replacePipes]),
      );
    }
    for (const template of ceilingTemplates) {
      expect(insertOptionIds(template)).toEqual(
        new Set([optionIds.ventilation, optionIds.lightEmbeds]),
      );
    }
  });

  it('give the stretch ceiling a canvas, an air gap and the slab', () => {
    const stretch = ceilingTemplates.find(
      (template) => template.materialTypeId === materialTypeIds.stretchCeiling,
    );

    expect(layerKeysOf(stretch ?? { layers: [] })).toEqual([
      'canvas',
      'ventilation_duct',
      'light_embeds',
      'gap',
      'slab',
    ]);
  });

  it('use the layer keys that the compatibility rules refer to', () => {
    const keysOf = (materialTypeId: string, templates = ceilingTemplates) =>
      layerKeysOf(
        templates.find((item) => item.materialTypeId === materialTypeId) ?? {
          layers: [],
        },
      );

    expect(keysOf(materialTypeIds.gypsumBoard, wallTemplates)).toContain(
      'gypsum_board',
    );
    expect(keysOf(materialTypeIds.gypsumBoard)).toEqual(
      expect.arrayContaining(['gypsum_board', 'suspension_frame']),
    );
    expect(keysOf(materialTypeIds.mdf)).toContain('suspension_frame');
  });

  it('have exactly one finish layer', () => {
    for (const { layers } of cutsDataset.layerTemplates) {
      expect(
        layers.filter((layer) => layer.binding.kind === 'FINISH'),
      ).toHaveLength(1);
    }
  });
});

describe('seed floor products', () => {
  it('have a thickness', () => {
    const missing = catalogDataset.products
      .filter((product) => FLOOR_CATEGORY_IDS.includes(product.categoryId))
      .filter((product) => product.thicknessMm === null)
      .map((product) => product.name.en);

    expect(missing).toEqual([]);
  });
});

describe('seed wall and ceiling products', () => {
  const surfaceProducts = catalogDataset.products.filter((product) =>
    SURFACE_CATEGORY_IDS.includes(product.categoryId),
  );

  it('have a thickness', () => {
    const missing = surfaceProducts
      .filter((product) => product.thicknessMm === null)
      .map((product) => product.name.en);

    expect(missing).toEqual([]);
  });

  it('have a template for their material type or category', () => {
    const surfaceOf = new Map(
      catalogDataset.categories.map((item) => [item.id, item.surface]),
    );
    const missing = surfaceProducts
      .filter((product) => {
        const candidates = cutsDataset.layerTemplates.filter(
          (template) => template.surface === surfaceOf.get(product.categoryId),
        );
        return !(
          candidates.some(
            (template) =>
              template.materialTypeId !== null &&
              template.materialTypeId === product.materialTypeId,
          ) ||
          candidates.some(
            (template) => template.categoryId === product.categoryId,
          ) ||
          candidates.some(
            (template) =>
              template.categoryId === null && template.materialTypeId === null,
          )
        );
      })
      .map((product) => product.name.en);

    expect(missing).toEqual([]);
  });
});

describe('seed layer template reachability', () => {
  const surfaceOf = new Map(
    catalogDataset.categories.map((item) => [item.id, item.surface]),
  );
  const chosenIds = new Set<string>();
  for (const product of catalogDataset.products) {
    const candidates = cutsDataset.layerTemplates.filter(
      (template) => template.surface === surfaceOf.get(product.categoryId),
    );
    const chosen =
      candidates.find(
        (template) => template.materialTypeId === product.materialTypeId,
      ) ??
      candidates.find(
        (template) => template.categoryId === product.categoryId,
      ) ??
      candidates.find(
        (template) =>
          template.categoryId === null && template.materialTypeId === null,
      );
    if (chosen !== undefined) {
      chosenIds.add(chosen.id);
    }
  }

  it.each([
    ['floor', floorTemplates],
    ['wall', wallTemplates],
    ['ceiling', ceilingTemplates],
  ])('leave no %s template unreachable from a seed product', (_, templates) => {
    const unreachable = templates
      .filter((template) => !chosenIds.has(template.id))
      .map((template) => template.name);

    expect(unreachable).toEqual([]);
  });
});
