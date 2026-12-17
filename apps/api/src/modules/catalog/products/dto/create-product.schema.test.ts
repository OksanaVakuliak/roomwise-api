import { describe, expect, it } from 'vitest';
import {
  createProductSchema,
  productImagesInputSchema,
  productThicknessMmSchema,
} from './create-product.schema';

describe('productImagesInputSchema', () => {
  it('accepts distinct image ids with at most one primary', () => {
    const result = productImagesInputSchema.safeParse([
      { imageId: crypto.randomUUID(), isPrimary: true },
      { imageId: crypto.randomUUID(), isPrimary: false },
    ]);

    expect(result.success).toBe(true);
  });

  it('rejects more than one primary image', () => {
    const result = productImagesInputSchema.safeParse([
      { imageId: crypto.randomUUID(), isPrimary: true },
      { imageId: crypto.randomUUID(), isPrimary: true },
    ]);

    expect(result.success).toBe(false);
  });

  it('rejects a repeated image id', () => {
    const imageId = crypto.randomUUID();

    const result = productImagesInputSchema.safeParse([
      { imageId, isPrimary: true },
      { imageId, isPrimary: false },
    ]);

    expect(result.success).toBe(false);
  });
});

describe('productThicknessMmSchema', () => {
  it.each([0.1, 8, 8.5, 0.7, 200])('accepts %s', (value) => {
    expect(productThicknessMmSchema.safeParse(value).success).toBe(true);
  });

  it.each([0, 0.05, 8.25, 200.1])('rejects %s', (value) => {
    expect(productThicknessMmSchema.safeParse(value).success).toBe(false);
  });
});

describe('createProductSchema compatibility attributes', () => {
  const base = {
    categoryId: crypto.randomUUID(),
    materialTypeId: crypto.randomUUID(),
    name: { en: 'Laminate', uk: 'Ламінат' },
    description: { en: 'Oak laminate', uk: 'Дубовий ламінат' },
    brand: 'Floorwise',
    manufacturer: 'Floorwise Mfg',
    color: { en: 'Oak', uk: 'Дуб' },
    size: { en: '1380x193', uk: '1380x193' },
    priceCents: 1800,
    unit: 'SQM',
    heatedFloorCompatible: true,
    images: [],
    attributes: [],
  };

  function issuePaths(input: Record<string, unknown>) {
    const result = createProductSchema.safeParse({ ...base, ...input });
    return result.success
      ? []
      : result.error.issues.map((issue) => issue.path.join('.'));
  }

  it('accepts both fields, null and absence', () => {
    expect(
      issuePaths({ moistureResistant: true, maxWeightKgSqm: 45.5 }),
    ).toEqual([]);
    expect(
      issuePaths({ moistureResistant: null, maxWeightKgSqm: null }),
    ).toEqual([]);
    expect(issuePaths({})).toEqual([]);
    expect(issuePaths({ maxWeightKgSqm: 200 })).toEqual([]);
  });

  it.each([0, -1, '45', 200.5, 22.85])('rejects maxWeightKgSqm %j', (value) => {
    expect(issuePaths({ maxWeightKgSqm: value })).toContain('maxWeightKgSqm');
  });

  it.each(['yes', 1])('rejects moistureResistant %j', (value) => {
    expect(issuePaths({ moistureResistant: value })).toContain(
      'moistureResistant',
    );
  });
});
