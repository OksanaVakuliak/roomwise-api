import type { PricingData } from '@roomwise/calc-engine';
import { Subject } from 'rxjs';
import type { PrismaService } from '../../src/common/prisma/prisma.service';
import { Prisma } from '../../src/generated/prisma/client';
import {
  PublicationStatus,
  SurfaceKind,
} from '../../src/generated/prisma/enums';
import type { CatalogChangeNotifier } from '../../src/modules/catalog/common/catalog-change.notifier';
import { catalogDataset } from '../../src/modules/catalog/dataset/data';
import { CatalogPricingReadService } from '../../src/modules/catalog/pricing-read/catalog-pricing-read.service';
import { cutsDataset } from '../../src/modules/cuts/dataset/data';
import { CutsPricingReadService } from '../../src/modules/cuts/pricing-read/cuts-pricing-read.service';
import { pricingDataset } from '../../src/modules/pricing/dataset/data';
import type { ExchangeRateService } from '../../src/modules/pricing/exchange-rate/exchange-rate.service';
import { PricingDataService } from '../../src/modules/pricing/pricing-data/pricing-data.service';

const decimal = (value: number) => new Prisma.Decimal(value);
const nullableDecimal = (value: number | null | undefined) =>
  value === null || value === undefined ? null : decimal(value);

function createPrisma() {
  const { limits } = pricingDataset;
  const roomTypeCodes = new Map(
    catalogDataset.roomTypes.map((roomType) => [roomType.id, roomType.code]),
  );

  return {
    roomType: {
      findMany: async () =>
        catalogDataset.roomTypes.map(({ id, code }) => ({ id, code })),
    },
    category: {
      findMany: async () =>
        catalogDataset.categories.map((category) => ({
          id: category.id,
          wastePercent: decimal(category.wastePercent),
          surface: category.surface,
          requiresPutty: category.requiresPutty ?? true,
        })),
    },
    materialType: {
      findMany: async () =>
        catalogDataset.materialTypes.map(({ id, code }) => ({ id, code })),
    },
    product: {
      findMany: async () =>
        catalogDataset.products.map((product) => ({
          id: product.id,
          categoryId: product.categoryId,
          materialTypeId: product.materialTypeId,
          priceCents: product.priceCents,
          unit: product.unit,
          wastePercentOverride: nullableDecimal(product.wastePercentOverride),
          heatedFloorCompatible: product.heatedFloorCompatible,
          thicknessMm: nullableDecimal(product.thicknessMm),
          compatAttributes: product.compatAttributes ?? {},
          status: product.status,
        })),
    },
    engineeringPackageItem: {
      findMany: async () =>
        catalogDataset.engineeringItems.filter(
          (item) => item.status === PublicationStatus.PUBLISHED,
        ),
    },
    option: {
      findMany: async () =>
        catalogDataset.options.map((option) => ({
          ...option,
          optionRoomTypes: option.roomTypeIds.map((roomTypeId) => ({
            roomType: { code: roomTypeCodes.get(roomTypeId) },
          })),
        })),
    },
    pricingSettings: {
      findUnique: async () => ({
        totalAreaMinSqm: decimal(limits.totalAreaSqm.min),
        totalAreaMaxSqm: decimal(limits.totalAreaSqm.max),
        roomsMin: limits.rooms.min,
        roomsMax: limits.rooms.max,
        roomSideMinM: decimal(limits.roomSideM.min),
        roomSideMaxM: decimal(limits.roomSideM.max),
        roomHeightMinM: decimal(limits.roomHeightM.min),
        roomHeightMaxM: decimal(limits.roomHeightM.max),
        missingAreaHintSqm: decimal(limits.missingAreaHintSqm),
      }),
    },
    coefficient: {
      findMany: async () =>
        pricingDataset.coefficients.map((coefficient) => ({
          ...coefficient,
          value: decimal(coefficient.value),
        })),
    },
    pricingRule: {
      findMany: async () =>
        pricingDataset.rules.map((rule) => ({
          ...rule,
          surface: rule.surface ?? SurfaceKind.NONE,
        })),
    },
    layerTemplate: { findMany: async () => cutsDataset.layerTemplates },
    compatibilityRule: {
      findMany: async () => cutsDataset.compatibilityRules,
    },
  };
}

export async function seedPricingData(): Promise<PricingData> {
  const prisma = createPrisma() as unknown as PrismaService;
  const exchangeRates = {
    activeRate: async () => null,
    requestRefreshIfStale: () => undefined,
    changes$: new Subject(),
  } as unknown as ExchangeRateService;
  const catalogChanges = {
    changes$: new Subject(),
  } as unknown as CatalogChangeNotifier;

  return new PricingDataService(
    prisma,
    new CatalogPricingReadService(prisma),
    new CutsPricingReadService(prisma),
    catalogChanges,
    exchangeRates,
  ).get();
}
