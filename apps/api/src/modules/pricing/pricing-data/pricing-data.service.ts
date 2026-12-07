import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import {
  type CompatibilityRule,
  CompatibilityRuleSchema,
  type LayerTemplate,
  LayerTemplateSchema,
  type LocalizedText,
  type PricingData,
  PricingDataSchema,
  type PricingLimits,
  type PricingRule,
} from '@roomwise/calc-engine';
import type { Subscription } from 'rxjs';
import { canonicalHash } from '../../../common/hashing/canonical-hash';
import { toLocalizedText } from '../../../common/i18n/to-localized-text';
import { PrismaService } from '../../../common/prisma/prisma.service';
import type { Prisma } from '../../../generated/prisma/client';
import {
  CoefficientGroup,
  PublicationStatus,
  SurfaceKind,
} from '../../../generated/prisma/enums';
import { CatalogChangeNotifier } from '../../catalog/common/catalog-change.notifier';
import { CatalogPricingReadService } from '../../catalog/pricing-read/catalog-pricing-read.service';
import { ExchangeRateService } from '../exchange-rate/exchange-rate.service';

const SETTINGS_ID = 1;
const RULE_LEVEL_ORDER = {
  OBJECT: 0,
  SURFACE: 1,
  CATEGORY: 2,
  MATERIAL_TYPE: 3,
} as const;

type PricingDataBody = Omit<PricingData, 'version'>;
type CoefficientRow = Prisma.CoefficientGetPayload<object>;
type SettingsRow = Prisma.PricingSettingsGetPayload<object>;

function toCoefficients(rows: CoefficientRow[]): Record<string, number> {
  return Object.fromEntries(rows.map((row) => [row.key, row.value.toNumber()]));
}

function toAccessories(rows: CoefficientRow[]): Record<string, LocalizedText> {
  return Object.fromEntries(
    rows
      .filter((row) => row.group === CoefficientGroup.MATERIAL_EXTRA)
      .map((row) => [row.key, toLocalizedText(row.name)]),
  );
}

function toLimits(settings: SettingsRow): PricingLimits {
  return {
    totalAreaSqm: {
      min: settings.totalAreaMinSqm.toNumber(),
      max: settings.totalAreaMaxSqm.toNumber(),
    },
    rooms: { min: settings.roomsMin, max: settings.roomsMax },
    roomSideM: {
      min: settings.roomSideMinM.toNumber(),
      max: settings.roomSideMaxM.toNumber(),
    },
    roomHeightM: {
      min: settings.roomHeightMinM.toNumber(),
      max: settings.roomHeightMaxM.toNumber(),
    },
    missingAreaHintSqm: settings.missingAreaHintSqm.toNumber(),
  };
}

@Injectable()
export class PricingDataService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PricingDataService.name);
  private cached: PricingData | null = null;
  private pending: Promise<PricingData> | null = null;
  private generation = 0;
  private subscriptions: Subscription[] = [];

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CatalogPricingReadService)
    private readonly catalog: CatalogPricingReadService,
    @Inject(CatalogChangeNotifier)
    private readonly catalogChanges: CatalogChangeNotifier,
    @Inject(ExchangeRateService)
    private readonly exchangeRates: ExchangeRateService,
  ) {}

  onModuleInit(): void {
    this.subscriptions = [
      this.catalogChanges.changes$.subscribe(() => this.invalidate()),
      this.exchangeRates.changes$.subscribe(() => this.invalidate()),
    ];
  }

  onModuleDestroy(): void {
    for (const subscription of this.subscriptions) {
      subscription.unsubscribe();
    }
    this.subscriptions = [];
  }

  invalidate(): void {
    this.generation += 1;
    this.cached = null;
    this.pending = null;
  }

  async get(): Promise<PricingData> {
    this.exchangeRates.requestRefreshIfStale();

    if (this.cached) {
      return this.cached;
    }

    if (!this.pending) {
      const generation = this.generation;
      const pending = this.build().then((data) => {
        if (generation === this.generation) {
          this.cached = data;
          this.pending = null;
        }
        return data;
      });
      pending.catch(() => {
        if (this.pending === pending) {
          this.pending = null;
        }
      });
      this.pending = pending;
    }

    return this.pending;
  }

  private async build(): Promise<PricingData> {
    const [
      roomTypes,
      categories,
      materialTypes,
      products,
      packageItems,
      options,
      settings,
      coefficientRows,
      ruleRows,
      layerTemplates,
      compatibilityRules,
      exchangeRate,
    ] = await Promise.all([
      this.catalog.roomTypes(),
      this.catalog.categories(),
      this.catalog.materialTypes(),
      this.catalog.products(),
      this.catalog.packageItems(),
      this.catalog.options(),
      this.readSettings(),
      this.readCoefficients(),
      this.readRules(),
      this.readLayerTemplates(),
      this.readCompatibilityRules(),
      this.exchangeRates.activeRate(),
    ]);
    const limits = toLimits(settings);

    const categoryIds = new Set(categories.map((category) => category.id));
    const materialTypeIds = new Set(
      materialTypes.map((materialType) => materialType.id),
    );
    const rules = ruleRows.filter(
      (rule) =>
        (rule.categoryId === null || categoryIds.has(rule.categoryId)) &&
        (rule.materialTypeId === null ||
          materialTypeIds.has(rule.materialTypeId)) &&
        (rule.level === 'OBJECT' || rule.level === 'SURFACE') ===
          (rule.quantityFormula === null),
    );

    const publishedTemplates = layerTemplates.filter(
      (template) =>
        (template.categoryId === null ||
          categoryIds.has(template.categoryId)) &&
        (template.materialTypeId === null ||
          materialTypeIds.has(template.materialTypeId)),
    );

    const body: PricingDataBody = {
      exchangeRate,
      limits,
      coefficients: toCoefficients(coefficientRows),
      accessories: toAccessories(coefficientRows),
      rules,
      roomTypes,
      categories,
      materialTypes,
      products,
      packageItems,
      options,
      layerTemplates: publishedTemplates,
      compatibilityRules,
    };

    return PricingDataSchema.parse({ ...body, version: canonicalHash(body) });
  }

  private async readSettings(): Promise<SettingsRow> {
    const settings = await this.prisma.pricingSettings.findUnique({
      where: { id: SETTINGS_ID },
    });

    if (!settings) {
      throw new Error('Pricing settings are missing; run the seed.');
    }

    return settings;
  }

  async coefficients(): Promise<Record<string, number>> {
    return toCoefficients(await this.readCoefficients());
  }

  private readCoefficients(): Promise<CoefficientRow[]> {
    return this.prisma.coefficient.findMany({ orderBy: { key: 'asc' } });
  }

  private async readRules(): Promise<PricingRule[]> {
    const rows = await this.prisma.pricingRule.findMany();

    return rows
      .map((row) => ({
        id: row.id,
        level: row.level,
        categoryId: row.categoryId,
        materialTypeId: row.materialTypeId,
        name: row.name as PricingRule['name'],
        quantityFormula: row.quantityFormula,
        surface: row.surface === SurfaceKind.NONE ? null : row.surface,
        baseComponent: row.baseComponent,
        costFormula: row.costFormula,
        laborFormula: row.laborFormula,
        sortOrder: row.sortOrder,
      }))
      .sort(
        (left, right) =>
          RULE_LEVEL_ORDER[left.level] - RULE_LEVEL_ORDER[right.level] ||
          left.sortOrder - right.sortOrder ||
          (left.id < right.id ? -1 : left.id > right.id ? 1 : 0),
      );
  }

  private async readLayerTemplates(): Promise<LayerTemplate[]> {
    const rows = await this.prisma.layerTemplate.findMany({
      where: { status: PublicationStatus.PUBLISHED },
    });
    const templates: LayerTemplate[] = [];

    for (const row of rows) {
      const parsed = LayerTemplateSchema.safeParse({
        id: row.id,
        surface: row.surface,
        categoryId: row.categoryId,
        materialTypeId: row.materialTypeId,
        name: row.name,
        layers: row.layers,
      });

      if (parsed.success) {
        templates.push(parsed.data);
      } else {
        this.logger.warn(`Skipping invalid layer template ${row.id}`);
      }
    }

    return templates.sort(
      (left, right) =>
        (left.surface < right.surface
          ? -1
          : left.surface > right.surface
            ? 1
            : 0) || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0),
    );
  }

  private async readCompatibilityRules(): Promise<CompatibilityRule[]> {
    const rows = await this.prisma.compatibilityRule.findMany({
      where: { enabled: true },
      orderBy: [{ sortOrder: 'asc' }, { key: 'asc' }],
    });
    const rules: CompatibilityRule[] = [];

    for (const row of rows) {
      const parsed = CompatibilityRuleSchema.safeParse({
        id: row.id,
        key: row.key,
        severity: row.severity,
        subject: row.subject,
        context: row.context,
        requires: row.requires,
        message: row.message,
        tag: row.tag,
        sortOrder: row.sortOrder,
      });

      if (parsed.success) {
        rules.push(parsed.data);
      } else {
        this.logger.warn(`Skipping invalid compatibility rule ${row.key}`);
      }
    }

    return rules;
  }
}
