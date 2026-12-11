import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  type CompatibilityRule,
  CompatibilityRuleSchema,
  type LayerTemplate,
  LayerTemplateSchema,
  type TemplateLayer,
} from '@roomwise/calc-engine';
import type { LocalizedText } from '../../../common/i18n/localized-text.schema';
import { toLocalizedText } from '../../../common/i18n/to-localized-text';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { PublicationStatus } from '../../../generated/prisma/enums';

@Injectable()
export class CutsPricingReadService {
  private readonly logger = new Logger(CutsPricingReadService.name);

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async layerTemplates(): Promise<LayerTemplate[]> {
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

  async layerTemplatesReferencingRule(
    ruleId: string,
  ): Promise<Array<{ id: string; name: LocalizedText }>> {
    const rows = await this.prisma.layerTemplate.findMany({
      select: { id: true, name: true, layers: true },
      orderBy: { id: 'asc' },
    });

    return rows
      .filter((row) =>
        (row.layers as TemplateLayer[]).some(
          ({ binding }) =>
            (binding.kind === 'BASE' || binding.kind === 'PREP') &&
            binding.ruleId === ruleId,
        ),
      )
      .map((row) => ({ id: row.id, name: toLocalizedText(row.name) }));
  }

  async compatibilityRules(): Promise<CompatibilityRule[]> {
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
