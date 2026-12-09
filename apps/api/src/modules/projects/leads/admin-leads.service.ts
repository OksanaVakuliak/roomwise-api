import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { staleRevisionError } from '../../../common/concurrency/revision';
import { AppError } from '../../../common/http/app-error';
import { ERROR_CODES } from '../../../common/http/error-codes';
import type { Language } from '../../../common/i18n/resolve-lang';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { isPrismaError } from '../../../common/prisma/prisma-error';
import { containsPattern } from '../../../common/search/search.schema';
import { Prisma } from '../../../generated/prisma/client';
import {
  IdempotencyScope,
  LeadStatus,
  Locale,
} from '../../../generated/prisma/enums';
import type { AuthenticatedAdmin } from '../../auth/current-admin.decorator';
import { CalculationsService } from '../calculations/calculations.service';
import type {
  AddLeadNoteInput,
  ChangeLeadStatusInput,
  LeadAdmin,
  LeadListItem,
  LeadListQuery,
  LeadListResponse,
  LeadNote,
} from './dto/admin-lead.schema';
import {
  maskCalculationRoomNames,
  maskEmail,
  maskName,
  maskPhone,
} from './lead-masking';

const MAX_LEAD_NUMBER = 2_147_483_647;
const DEFAULT_LANGUAGE: Language = 'en';

const LANGUAGE_BY_LOCALE: Record<Locale, Language> = {
  [Locale.EN]: 'en',
  [Locale.UK]: 'uk',
};

const ADMIN_REF_SELECT = { select: { id: true, login: true } } as const;

const LIST_SELECT = {
  id: true,
  number: true,
  createdAt: true,
  status: true,
  name: true,
  phone: true,
  email: true,
  expiredAtSubmission: true,
  calculationVersion: { select: { totalUsdCents: true } },
} satisfies Prisma.LeadSelect;

const DETAIL_SELECT = {
  ...LIST_SELECT,
  comment: true,
  consentText: true,
  consentAt: true,
  locale: true,
  revision: true,
  calculationVersion: {
    select: {
      number: true,
      totalUsdCents: true,
      calculation: { select: { publicId: true } },
    },
  },
  statusChanges: {
    orderBy: { changedAt: 'asc' },
    select: {
      fromStatus: true,
      toStatus: true,
      changedAt: true,
      changedBy: ADMIN_REF_SELECT,
    },
  },
  notes: {
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      text: true,
      createdAt: true,
      author: ADMIN_REF_SELECT,
    },
  },
} satisfies Prisma.LeadSelect;

type ListRow = Prisma.LeadGetPayload<{ select: typeof LIST_SELECT }>;
type DetailRow = Prisma.LeadGetPayload<{ select: typeof DETAIL_SELECT }>;

function listItemOf(row: ListRow, masked: boolean): LeadListItem {
  return {
    id: row.id,
    number: row.number,
    createdAt: row.createdAt.toISOString(),
    status: row.status,
    name: masked ? maskName(row.name) : row.name,
    phone: masked ? maskPhone(row.phone) : row.phone,
    email: masked ? maskEmail(row.email) : row.email,
    expiredAtSubmission: row.expiredAtSubmission,
    totalUsdCents: row.calculationVersion.totalUsdCents,
    masked,
  };
}

@Injectable()
export class AdminLeadsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CalculationsService)
    private readonly calculations: CalculationsService,
  ) {}

  async list(
    query: LeadListQuery,
    admin: Pick<AuthenticatedAdmin, 'isDemo'>,
  ): Promise<LeadListResponse> {
    const matchingIds = query.q
      ? await this.searchIds(query.q, admin.isDemo)
      : null;
    const where: Prisma.LeadWhereInput = {
      status: query.status ?? { not: LeadStatus.SPAM },
      ...(matchingIds ? { id: { in: matchingIds } } : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.lead.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { number: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: LIST_SELECT,
      }),
      this.prisma.lead.count({ where }),
    ]);

    return {
      items: rows.map((row) => listItemOf(row, admin.isDemo)),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  private async searchIds(term: string, isDemo: boolean): Promise<string[]> {
    const conditions: Prisma.Sql[] = [];
    const digits = term.replace(/\D/g, '');

    if (!isDemo) {
      conditions.push(Prisma.sql`"name" ILIKE ${containsPattern(term)}`);
    }

    if (!isDemo && digits) {
      conditions.push(Prisma.sql`"phone" LIKE ${`%${digits}%`}`);
    }

    if (/^\d+$/.test(term) && Number(term) <= MAX_LEAD_NUMBER) {
      conditions.push(Prisma.sql`"number" = ${Number(term)}`);
    }

    if (conditions.length === 0) {
      return [];
    }

    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "leads" WHERE ${Prisma.join(conditions, ' OR ')}
    `;

    return rows.map((row) => row.id);
  }

  async get(
    id: string,
    lang: Language,
    admin: Pick<AuthenticatedAdmin, 'isDemo'>,
  ): Promise<LeadAdmin> {
    const lead = await this.prisma.lead.findUnique({
      where: { id },
      select: DETAIL_SELECT,
    });

    if (!lead) {
      throw new AppError(ERROR_CODES.NOT_FOUND);
    }

    return this.present(lead, lang, admin);
  }

  private async present(
    lead: DetailRow,
    lang: Language,
    admin: Pick<AuthenticatedAdmin, 'isDemo'>,
  ): Promise<LeadAdmin> {
    const masked = admin.isDemo;
    const calculation = await this.calculations.findVersion(
      lead.calculationVersion.calculation.publicId,
      lead.calculationVersion.number,
      lang,
    );

    const view = masked ? maskCalculationRoomNames(calculation) : calculation;

    return {
      ...listItemOf(lead, masked),
      comment: masked ? null : lead.comment,
      consentText: masked ? null : lead.consentText,
      consentAt: lead.consentAt.toISOString(),
      locale: LANGUAGE_BY_LOCALE[lead.locale],
      revision: lead.revision,
      statusHistory: lead.statusChanges.map((change) => ({
        fromStatus: change.fromStatus,
        toStatus: change.toStatus,
        changedAt: change.changedAt.toISOString(),
        changedBy: change.changedBy,
      })),
      notes: lead.notes.map((note) => ({
        id: note.id,
        text: masked ? null : note.text,
        createdAt: note.createdAt.toISOString(),
        author: note.author,
      })),
      calculation: view,
      risks: view.risks,
    };
  }

  async changeStatus(
    id: string,
    input: ChangeLeadStatusInput,
    admin: AuthenticatedAdmin,
    lang: Language = DEFAULT_LANGUAGE,
  ): Promise<LeadAdmin> {
    const updated = await this.prisma.$transaction(async (tx) => {
      const current = await tx.lead.findUnique({
        where: { id },
        select: { status: true, revision: true },
      });

      if (!current) {
        throw new AppError(ERROR_CODES.NOT_FOUND);
      }
      if (current.revision !== input.revision) {
        throw staleRevisionError(current.revision);
      }
      if (current.status === input.status) {
        throw new AppError(ERROR_CODES.SAME_STATUS);
      }

      const { count } = await tx.lead.updateMany({
        where: { id, revision: input.revision },
        data: { status: input.status, revision: randomUUID() },
      });

      if (count === 0) {
        const latest = await tx.lead.findUnique({
          where: { id },
          select: { revision: true },
        });
        if (!latest) {
          throw new AppError(ERROR_CODES.NOT_FOUND);
        }
        throw staleRevisionError(latest.revision);
      }

      await tx.leadStatusChange.create({
        data: {
          leadId: id,
          fromStatus: current.status,
          toStatus: input.status,
          changedById: admin.id,
        },
      });

      return tx.lead.findUniqueOrThrow({
        where: { id },
        select: DETAIL_SELECT,
      });
    });

    return this.present(updated, lang, admin);
  }

  async addNote(
    id: string,
    input: AddLeadNoteInput,
    admin: AuthenticatedAdmin,
  ): Promise<LeadNote> {
    const note = await this.prisma.leadNote
      .create({
        data: { leadId: id, text: input.text, authorId: admin.id },
        select: { id: true, text: true, createdAt: true },
      })
      .catch((error: unknown) => {
        if (isPrismaError(error, 'P2003')) {
          throw new AppError(ERROR_CODES.NOT_FOUND);
        }
        throw error;
      });

    return {
      id: note.id,
      text: note.text,
      createdAt: note.createdAt.toISOString(),
      author: { id: admin.id, login: admin.login },
    };
  }

  async delete(id: string): Promise<void> {
    const [, { count }] = await this.prisma.$transaction([
      this.prisma.idempotencyKey.deleteMany({
        where: { scope: IdempotencyScope.LEAD, resultId: id },
      }),
      this.prisma.lead.deleteMany({ where: { id } }),
    ]);

    if (count === 0) {
      throw new AppError(ERROR_CODES.NOT_FOUND);
    }
  }
}
