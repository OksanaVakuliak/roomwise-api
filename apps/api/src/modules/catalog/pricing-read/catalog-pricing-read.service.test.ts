import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../common/prisma/prisma.service';
import { Prisma } from '../../../generated/prisma/client';
import {
  OptionCode,
  OptionKind,
  OptionUnit,
  ProductUnit,
  PublicationStatus,
  RoomTypeCode,
  Scope,
  SurfaceKind,
} from '../../../generated/prisma/enums';
import { CatalogPricingReadService } from './catalog-pricing-read.service';

function createPrisma(models: Record<string, unknown[]>) {
  const prisma: Record<string, unknown> = {};
  for (const [model, rows] of Object.entries(models)) {
    prisma[model] = { findMany: vi.fn().mockResolvedValue(rows) };
  }
  return prisma as unknown as PrismaService;
}

function createService(models: Record<string, unknown[]>) {
  const prisma = createPrisma(models);
  return { service: new CatalogPricingReadService(prisma), prisma };
}

describe('CatalogPricingReadService', () => {
  it('reads room types as id and code', async () => {
    const { service } = createService({
      roomType: [{ id: 'room-1', code: RoomTypeCode.KITCHEN }],
    });

    await expect(service.roomTypes()).resolves.toEqual([
      { id: 'room-1', code: RoomTypeCode.KITCHEN },
    ]);
  });

  it('converts category waste percent to a number', async () => {
    const { service } = createService({
      category: [
        {
          id: 'category-1',
          wastePercent: new Prisma.Decimal('10.50'),
          surface: SurfaceKind.FLOOR,
          requiresPutty: false,
        },
      ],
    });

    await expect(service.categories()).resolves.toEqual([
      {
        id: 'category-1',
        wastePercent: 10.5,
        surface: SurfaceKind.FLOOR,
        requiresPutty: false,
      },
    ]);
  });

  it('reads category summaries as id and localized name', async () => {
    const { service } = createService({
      category: [{ id: 'category-1', name: { en: 'Floor', uk: 'Підлога' } }],
    });

    await expect(service.categorySummaries()).resolves.toEqual([
      { id: 'category-1', name: { en: 'Floor', uk: 'Підлога' } },
    ]);
  });

  it('sorts category summaries by english name, then id', async () => {
    const { service } = createService({
      category: [
        { id: 'c', name: { en: 'Walls', uk: 'Стіни' } },
        { id: 'b', name: { en: 'Floor', uk: 'Підлога' } },
        { id: 'a', name: { en: 'Floor', uk: 'Підлога' } },
      ],
    });

    const result = await service.categorySummaries();

    expect(result.map((category) => category.id)).toEqual(['a', 'b', 'c']);
  });

  it('reads material types as id and code', async () => {
    const { service } = createService({
      materialType: [{ id: 'material-1', code: 'tile' }],
    });

    await expect(service.materialTypes()).resolves.toEqual([
      { id: 'material-1', code: 'tile' },
    ]);
  });

  it.each([
    [PublicationStatus.PUBLISHED, true],
    [PublicationStatus.DRAFT, false],
    [PublicationStatus.ARCHIVED, false],
  ])('marks a %s product as available=%s', async (status, available) => {
    const { service } = createService({
      product: [
        {
          id: 'product-1',
          categoryId: 'category-1',
          materialTypeId: 'material-1',
          priceCents: 2500,
          unit: ProductUnit.SQM,
          wastePercentOverride: new Prisma.Decimal('7.25'),
          heatedFloorCompatible: true,
          thicknessMm: null,
          compatAttributes: {},
          status,
        },
      ],
    });

    await expect(service.products()).resolves.toEqual([
      {
        id: 'product-1',
        categoryId: 'category-1',
        materialTypeId: 'material-1',
        priceCents: 2500,
        unit: ProductUnit.SQM,
        wastePercentOverride: 7.25,
        heatedFloorCompatible: true,
        available,
        thicknessMm: null,
        attributes: { heatedFloorCompatible: true },
      },
    ]);
  });

  it('converts product thickness to a number and keeps only valid compat attributes', async () => {
    const { service } = createService({
      product: [
        {
          id: 'product-1',
          categoryId: 'category-1',
          materialTypeId: 'material-1',
          priceCents: 100,
          unit: ProductUnit.SQM,
          wastePercentOverride: null,
          heatedFloorCompatible: true,
          thicknessMm: new Prisma.Decimal('12.5'),
          compatAttributes: {
            moistureResistant: true,
            maxWeightKgSqm: 40,
            heatedFloorCompatible: false,
            unknownKey: true,
            badNumber: 1,
          },
          status: PublicationStatus.PUBLISHED,
        },
        {
          id: 'product-2',
          categoryId: 'category-1',
          materialTypeId: 'material-1',
          priceCents: 100,
          unit: ProductUnit.SQM,
          wastePercentOverride: null,
          heatedFloorCompatible: false,
          thicknessMm: null,
          compatAttributes: {
            moistureResistant: 1,
            maxWeightKgSqm: Number.POSITIVE_INFINITY,
            heatedFloorCompatible: true,
          },
          status: PublicationStatus.PUBLISHED,
        },
      ],
    });

    const [first, second] = await service.products();

    expect(first.thicknessMm).toBe(12.5);
    expect(first.attributes).toEqual({
      heatedFloorCompatible: true,
      moistureResistant: true,
      maxWeightKgSqm: 40,
    });
    expect(second.thicknessMm).toBeNull();
    expect(second.attributes).toEqual({ heatedFloorCompatible: false });
  });

  it('keeps a missing product waste override as null', async () => {
    const { service } = createService({
      product: [
        {
          id: 'product-1',
          categoryId: 'category-1',
          materialTypeId: 'material-1',
          priceCents: 100,
          unit: ProductUnit.PIECE,
          wastePercentOverride: null,
          heatedFloorCompatible: false,
          thicknessMm: null,
          compatAttributes: {},
          status: PublicationStatus.PUBLISHED,
        },
      ],
    });

    const [product] = await service.products();

    expect(product.wastePercentOverride).toBeNull();
  });

  it('reads only published engineering package items', async () => {
    const { service, prisma } = createService({
      engineeringPackageItem: [
        {
          id: 'item-1',
          includedInBase: false,
          priceCents: 5000,
          unit: OptionUnit.ROOM,
        },
        { id: 'item-2', includedInBase: true, priceCents: null, unit: null },
      ],
    });

    await expect(service.packageItems()).resolves.toEqual([
      {
        id: 'item-1',
        includedInBase: false,
        priceCents: 5000,
        unit: OptionUnit.ROOM,
      },
      { id: 'item-2', includedInBase: true, priceCents: null, unit: null },
    ]);
    expect(prisma.engineeringPackageItem.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: PublicationStatus.PUBLISHED },
      }),
    );
  });

  it('flattens option room types into sorted codes and derives availability', async () => {
    const { service } = createService({
      option: [
        {
          id: 'option-1',
          code: OptionCode.HEATED_FLOOR,
          kind: OptionKind.ADDITIONAL,
          priceCents: 1500,
          unit: OptionUnit.PIECE,
          minQuantity: 1,
          maxQuantity: 4,
          priceCoefficientKeys: ['wire', 'cable'],
          scopes: [Scope.PARTIAL, Scope.FULL],
          status: PublicationStatus.ARCHIVED,
          optionRoomTypes: [
            { roomType: { code: RoomTypeCode.KITCHEN } },
            { roomType: { code: RoomTypeCode.BEDROOM } },
          ],
        },
      ],
    });

    await expect(service.options()).resolves.toEqual([
      {
        id: 'option-1',
        code: OptionCode.HEATED_FLOOR,
        kind: OptionKind.ADDITIONAL,
        priceCents: 1500,
        unit: OptionUnit.PIECE,
        roomTypeCodes: [RoomTypeCode.BEDROOM, RoomTypeCode.KITCHEN],
        priceCoefficientKeys: ['cable', 'wire'],
        scopes: [Scope.FULL, Scope.PARTIAL],
        minQuantity: 1,
        maxQuantity: 4,
        available: false,
      },
    ]);
  });

  it('lists the options that use a coefficient key', async () => {
    const { service, prisma } = createService({
      option: [{ id: 'option-1', name: { en: 'Wiring', uk: 'Проводка' } }],
    });

    await expect(service.optionsUsingCoefficient('wire')).resolves.toEqual([
      { id: 'option-1', name: { en: 'Wiring', uk: 'Проводка' } },
    ]);
    expect(prisma.option.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { priceCoefficientKeys: { has: 'wire' } },
      }),
    );
  });

  it('returns the category ids that exist', async () => {
    const { service, prisma } = createService({
      category: [{ id: 'category-1' }],
    });

    const existing = await service.existingCategoryIds([
      'category-1',
      'category-2',
    ]);

    expect([...existing]).toEqual(['category-1']);
    expect(prisma.category.findMany).toHaveBeenCalledWith({
      where: { id: { in: ['category-1', 'category-2'] } },
      select: { id: true },
    });
  });

  it('returns the material type ids that exist', async () => {
    const { service } = createService({
      materialType: [{ id: 'material-2' }],
    });

    const existing = await service.existingMaterialTypeIds([
      'material-1',
      'material-2',
    ]);

    expect([...existing]).toEqual(['material-2']);
  });

  it('skips the query when no ids are given', async () => {
    const { service, prisma } = createService({
      category: [],
      materialType: [],
    });

    expect((await service.existingCategoryIds([])).size).toBe(0);
    expect((await service.existingMaterialTypeIds([])).size).toBe(0);
    expect(prisma.category.findMany).not.toHaveBeenCalled();
    expect(prisma.materialType.findMany).not.toHaveBeenCalled();
  });
});
