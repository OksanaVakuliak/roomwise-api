import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { RuleLevel } from '../../../generated/prisma/enums';

@Injectable()
export class PricingBindingReadService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async existingCoefficientKeys(keys: string[]): Promise<Set<string>> {
    if (keys.length === 0) {
      return new Set();
    }

    const rows = await this.prisma.coefficient.findMany({
      where: { key: { in: keys } },
      select: { key: true },
    });

    return new Set(rows.map((row) => row.key));
  }

  async baseComponentRuleIds(ids: string[]): Promise<Set<string>> {
    if (ids.length === 0) {
      return new Set();
    }

    const rows = await this.prisma.pricingRule.findMany({
      where: { id: { in: ids }, level: RuleLevel.OBJECT, baseComponent: true },
      select: { id: true },
    });

    return new Set(rows.map((row) => row.id));
  }
}
