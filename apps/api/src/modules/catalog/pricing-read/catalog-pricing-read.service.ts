import { Inject, Injectable } from '@nestjs/common';
import {
  COMPAT_ATTRIBUTE_KINDS,
  COMPAT_ATTRIBUTES,
  type PricingCategory,
  type PricingMaterialType,
  type PricingOption,
  type PricingPackageItem,
  type PricingProduct,
  type PricingRoomType,
} from '@roomwise/calc-engine';
import type { LocalizedText } from '../../../common/i18n/localized-text.schema';
import { toLocalizedText } from '../../../common/i18n/to-localized-text';
import { PrismaService } from '../../../common/prisma/prisma.service';
import type { Prisma } from '../../../generated/prisma/client';
import {
  OptionKind,
  PublicationStatus,
  type SurfaceKind,
} from '../../../generated/prisma/enums';

function toCompatAttributes(
  value: unknown,
  heatedFloorCompatible: boolean,
): Record<string, boolean | number> {
  const source =
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const attributes: Record<string, boolean | number> = {};

  for (const key of COMPAT_ATTRIBUTES.filter(
    (attribute) => attribute !== 'heatedFloorCompatible',
  )) {
    const entry = source[key];
    const kind = COMPAT_ATTRIBUTE_KINDS[key];
    if (
      (kind === 'boolean' && typeof entry === 'boolean') ||
      (kind === 'number' && typeof entry === 'number' && Number.isFinite(entry))
    ) {
      attributes[key] = entry;
    }
  }

  return { ...attributes, heatedFloorCompatible };
}

@Injectable()
export class CatalogPricingReadService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async roomTypes(): Promise<PricingRoomType[]> {
    const rows = await this.prisma.roomType.findMany({
      select: { id: true, code: true },
      orderBy: { sortOrder: 'asc' },
    });

    return rows.map((row) => ({ id: row.id, code: row.code }));
  }

  async categories(): Promise<PricingCategory[]> {
    const rows = await this.prisma.category.findMany({
      select: {
        id: true,
        wastePercent: true,
        surface: true,
        requiresPutty: true,
      },
      orderBy: { id: 'asc' },
    });

    return rows.map((row) => ({
      id: row.id,
      wastePercent: row.wastePercent.toNumber(),
      surface: row.surface,
      requiresPutty: row.requiresPutty,
    }));
  }

  async categorySummaries(): Promise<
    Array<{ id: string; name: LocalizedText }>
  > {
    const rows = await this.prisma.category.findMany({
      select: { id: true, name: true },
    });

    return rows
      .map((row) => ({ id: row.id, name: toLocalizedText(row.name) }))
      .sort(
        (left, right) =>
          left.name.en.localeCompare(right.name.en) ||
          (left.id < right.id ? -1 : left.id > right.id ? 1 : 0),
      );
  }

  async materialTypes(): Promise<PricingMaterialType[]> {
    const rows = await this.prisma.materialType.findMany({
      select: { id: true, code: true, surfacePrep: true },
      orderBy: { code: 'asc' },
    });

    return rows.map((row) => ({
      id: row.id,
      code: row.code,
      surfacePrep: row.surfacePrep,
    }));
  }

  async products(): Promise<PricingProduct[]> {
    const rows = await this.prisma.product.findMany({
      select: {
        id: true,
        categoryId: true,
        materialTypeId: true,
        priceCents: true,
        unit: true,
        wastePercentOverride: true,
        heatedFloorCompatible: true,
        thicknessMm: true,
        compatAttributes: true,
        status: true,
      },
      orderBy: { id: 'asc' },
    });

    return rows.map((row) => ({
      id: row.id,
      categoryId: row.categoryId,
      materialTypeId: row.materialTypeId,
      priceCents: row.priceCents,
      unit: row.unit,
      wastePercentOverride: row.wastePercentOverride?.toNumber() ?? null,
      heatedFloorCompatible: row.heatedFloorCompatible,
      available: row.status === PublicationStatus.PUBLISHED,
      thicknessMm: row.thicknessMm?.toNumber() ?? null,
      attributes: toCompatAttributes(
        row.compatAttributes,
        row.heatedFloorCompatible,
      ),
    }));
  }

  async packageItems(): Promise<PricingPackageItem[]> {
    const rows = await this.prisma.engineeringPackageItem.findMany({
      where: { status: PublicationStatus.PUBLISHED },
      select: {
        id: true,
        includedInBase: true,
        priceCents: true,
        unit: true,
      },
      orderBy: { sortOrder: 'asc' },
    });

    return rows.map((row) => ({
      id: row.id,
      includedInBase: row.includedInBase,
      priceCents: row.priceCents,
      unit: row.unit,
    }));
  }

  async options(): Promise<PricingOption[]> {
    const rows = await this.prisma.option.findMany({
      select: {
        id: true,
        code: true,
        kind: true,
        priceCents: true,
        unit: true,
        minQuantity: true,
        maxQuantity: true,
        priceCoefficientKeys: true,
        scopes: true,
        status: true,
        optionRoomTypes: { select: { roomType: { select: { code: true } } } },
      },
      orderBy: [{ kind: 'asc' }, { sortOrder: 'asc' }],
    });

    return rows.map((row) => ({
      id: row.id,
      code: row.code,
      kind: row.kind,
      priceCents: row.priceCents,
      unit: row.unit,
      roomTypeCodes: row.optionRoomTypes
        .map((link) => link.roomType.code)
        .sort(),
      priceCoefficientKeys: [...row.priceCoefficientKeys].sort(),
      scopes: [...row.scopes].sort(),
      minQuantity: row.minQuantity,
      maxQuantity: row.maxQuantity,
      available: row.status === PublicationStatus.PUBLISHED,
    }));
  }

  async optionsUsingCoefficient(
    key: string,
    client: Prisma.TransactionClient = this.prisma,
  ): Promise<Array<{ id: string; name: LocalizedText }>> {
    const rows = await client.option.findMany({
      where: { priceCoefficientKeys: { has: key } },
      select: { id: true, name: true },
      orderBy: { id: 'asc' },
    });

    return rows.map((row) => ({ id: row.id, name: toLocalizedText(row.name) }));
  }

  async optionsUsingCoefficients(): Promise<
    Array<{ id: string; name: LocalizedText; keys: string[] }>
  > {
    const rows = await this.prisma.option.findMany({
      where: { priceCoefficientKeys: { isEmpty: false } },
      select: { id: true, name: true, priceCoefficientKeys: true },
      orderBy: { id: 'asc' },
    });

    return rows.map((row) => ({
      id: row.id,
      name: toLocalizedText(row.name),
      keys: row.priceCoefficientKeys,
    }));
  }

  async existingEngineeringOptionIds(ids: string[]): Promise<Set<string>> {
    if (ids.length === 0) {
      return new Set();
    }

    const rows = await this.prisma.option.findMany({
      where: { id: { in: ids }, kind: OptionKind.ENGINEERING },
      select: { id: true },
    });

    return new Set(rows.map((row) => row.id));
  }

  async existingOptionIds(ids: string[]): Promise<Set<string>> {
    if (ids.length === 0) {
      return new Set();
    }

    const rows = await this.prisma.option.findMany({
      where: { id: { in: ids } },
      select: { id: true },
    });

    return new Set(rows.map((row) => row.id));
  }

  async categorySurfaces(ids: string[]): Promise<Map<string, SurfaceKind>> {
    if (ids.length === 0) {
      return new Map();
    }

    const rows = await this.prisma.category.findMany({
      where: { id: { in: ids } },
      select: { id: true, surface: true },
    });

    return new Map(rows.map((row) => [row.id, row.surface]));
  }

  async existingCategoryIds(ids: string[]): Promise<Set<string>> {
    if (ids.length === 0) {
      return new Set();
    }

    const rows = await this.prisma.category.findMany({
      where: { id: { in: ids } },
      select: { id: true },
    });

    return new Set(rows.map((row) => row.id));
  }

  async existingMaterialTypeIds(ids: string[]): Promise<Set<string>> {
    if (ids.length === 0) {
      return new Set();
    }

    const rows = await this.prisma.materialType.findMany({
      where: { id: { in: ids } },
      select: { id: true },
    });

    return new Set(rows.map((row) => row.id));
  }
}
