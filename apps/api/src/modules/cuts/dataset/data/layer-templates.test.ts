import { describe, expect, it } from 'vitest';
import { CoefficientGroup } from '../../../../generated/prisma/enums';
import { catalogDataset } from '../../../catalog/dataset/data';
import { categoryIds } from '../../../catalog/dataset/data/categories';
import { materialTypeIds } from '../../../catalog/dataset/data/material-types';
import { pricingDataset } from '../../../pricing/dataset/data';
import { cutsDataset } from '.';

const FLOOR_CATEGORY_IDS: string[] = [
  categoryIds.floorCovering,
  categoryIds.floorTile,
];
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
    const targets = cutsDataset.layerTemplates.map(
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
        if (binding.kind === 'BASE') {
          expect(baseRuleIds.has(binding.ruleId)).toBe(true);
        }
        if (binding.kind === 'ACCESSORY') {
          expect(accessoryKeys.has(binding.coefficientKey)).toBe(true);
        }
      }
    }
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
      .filter((product) => product.thicknessMm === undefined)
      .map((product) => product.name.en);

    expect(missing).toEqual([]);
  });
});
