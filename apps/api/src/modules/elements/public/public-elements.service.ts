import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  type ElementCatalog,
  ElementDefaultSetSchema,
  type ElementType,
  ElementTypeSchema,
} from '@roomwise/calc-engine';
import { canonicalHash } from '../../../common/hashing/canonical-hash';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { CatalogPricingReadService } from '../../catalog/pricing-read/catalog-pricing-read.service';
import { CatalogCache } from '../../catalog/public/catalog-cache';

const SETTINGS_ID = 1;
const DEFAULT_WALL_THICKNESS_MM = 120;
const CACHE_KEY = 'elements';

@Injectable()
export class PublicElementsService {
  private readonly logger = new Logger(PublicElementsService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CatalogCache) private readonly cache: CatalogCache,
    @Inject(CatalogPricingReadService)
    private readonly catalog: CatalogPricingReadService,
  ) {}

  get(): Promise<ElementCatalog> {
    return this.cache.getOrLoad(CACHE_KEY, () => this.build());
  }

  private async build(): Promise<ElementCatalog> {
    const [typeRows, setRows, settings, roomTypes] = await Promise.all([
      this.prisma.elementType.findMany({
        where: { enabled: true },
        orderBy: [{ sortOrder: 'asc' }, { kind: 'asc' }],
      }),
      this.prisma.elementDefaultSet.findMany(),
      this.prisma.elementSettings.findUnique({ where: { id: SETTINGS_ID } }),
      this.catalog.roomTypes(),
    ]);

    const types: ElementType[] = [];
    for (const row of typeRows) {
      const parsed = ElementTypeSchema.safeParse({
        id: row.id,
        kind: row.kind,
        name: row.name,
        widthMm: row.widthMm,
        heightMm: row.heightMm,
        depthMm: row.depthMm,
        bottomMm: row.bottomMm,
        constraints: row.constraints,
      });

      if (parsed.success) {
        types.push(parsed.data);
      } else {
        this.logger.warn(`Skipping invalid element type ${row.id}`);
      }
    }
    const typeIds = new Set(types.map((type) => type.id));

    const setsByRoomType = new Map(setRows.map((row) => [row.roomTypeId, row]));
    const defaultSets: ElementCatalog['defaultSets'] = [];
    for (const roomType of roomTypes) {
      const row = setsByRoomType.get(roomType.id);
      if (!row) {
        continue;
      }
      const parsed = ElementDefaultSetSchema.safeParse({
        roomTypeCode: roomType.code,
        items: row.items,
      });

      if (parsed.success) {
        defaultSets.push({
          roomTypeCode: parsed.data.roomTypeCode,
          items: parsed.data.items.filter((item) =>
            typeIds.has(item.elementTypeId),
          ),
        });
      } else {
        this.logger.warn(`Skipping invalid default set ${row.roomTypeId}`);
      }
    }

    const body = {
      settings: {
        wallThicknessMm: settings?.wallThicknessMm ?? DEFAULT_WALL_THICKNESS_MM,
      },
      types,
      defaultSets,
    };

    return { ...body, version: canonicalHash(body) };
  }
}
