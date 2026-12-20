import { Inject, Injectable } from '@nestjs/common';
import type { LocalizedText } from '../../../common/i18n/localized-text.schema';
import type { Language } from '../../../common/i18n/resolve-lang';
import { CatalogSnapshotReadService } from '../../catalog/snapshot-read/catalog-snapshot-read.service';
import type { PriceStatus } from '../calculations/price-status.schema';
import { type Snapshot, SnapshotSchema } from '../snapshot/snapshot.schema';
import type { Risk, VersionView } from './version-view.schema';

export interface PresentVersionInput {
  publicId: string;
  version: {
    number: number;
    snapshot: Snapshot;
    pricingVersion: string;
    incomplete: boolean;
    expiresAt: Date;
    createdAt: Date;
  };
  versions: {
    number: number;
    createdAt: Date;
    totalUsdCents: number;
    expiresAt: Date;
  }[];
  priceStatus: PriceStatus | null;
  lang: Language;
  now: Date;
}

export function parseStoredSnapshot(value: unknown): Snapshot {
  return SnapshotSchema.parse(value);
}

function pick(text: LocalizedText, lang: Language): string {
  return text[lang];
}

function pickNullable(
  text: LocalizedText | null,
  lang: Language,
): string | null {
  return text === null ? null : pick(text, lang);
}

export function risksOf(snapshot: Snapshot, lang: Language): Risk[] {
  const roomNameByClientId = new Map(
    snapshot.rooms.map((room) => [
      room.clientId,
      room.name ?? pick(room.roomTypeName, lang),
    ]),
  );

  return (snapshot.cuts?.rooms ?? []).flatMap((room) =>
    room.constructions.flatMap((construction) =>
      construction.remarks
        .filter((remark) => remark.severity === 'PROBLEM')
        .flatMap((remark) =>
          remark.messages.map((message, index) => ({
            roomClientId: room.roomClientId,
            roomName: roomNameByClientId.get(room.roomClientId) ?? '',
            surface: construction.surface,
            categoryId: construction.categoryId,
            number: remark.number,
            ruleId: remark.ruleIds[index] ?? '',
            title: { uk: message.uk.title, en: message.en.title },
          })),
        ),
    ),
  );
}

function isExpired(expiresAt: Date, now: Date): boolean {
  return now.getTime() >= expiresAt.getTime();
}

@Injectable()
export class VersionViewPresenter {
  constructor(
    @Inject(CatalogSnapshotReadService)
    private readonly catalog: CatalogSnapshotReadService,
  ) {}

  present(input: PresentVersionInput): VersionView {
    const { publicId, version, versions, priceStatus, lang, now } = input;
    const { snapshot } = version;
    const customNameByClientId = new Map(
      snapshot.rooms.map((room) => [room.clientId, room.name]),
    );

    return {
      publicId,
      number: version.number,
      createdAt: version.createdAt.toISOString(),
      expiresAt: version.expiresAt.toISOString(),
      expired: isExpired(version.expiresAt, now),
      incomplete: version.incomplete,
      pricingVersion: version.pricingVersion,
      style:
        snapshot.style === null
          ? null
          : { id: snapshot.style.id, name: pick(snapshot.style.name, lang) },
      configuration: snapshot.configuration,
      elements: snapshot.elements,
      rooms: snapshot.rooms.map(({ roomTypeName, name, ...room }) => ({
        ...room,
        name: name ?? pick(roomTypeName, lang),
        roomTypeName: pick(roomTypeName, lang),
      })),
      lines: snapshot.lines.map((line) => ({
        ...line,
        roomName:
          (line.roomClientId === null
            ? undefined
            : customNameByClientId.get(line.roomClientId)) ??
          pickNullable(line.roomName, lang),
        categoryName: pickNullable(line.categoryName, lang),
        optionName: pickNullable(line.optionName, lang),
        packageItemName: pickNullable(line.packageItemName, lang),
        ruleName: pickNullable(line.ruleName, lang),
        product:
          line.product === null
            ? null
            : {
                name: pick(line.product.name, lang),
                brand: line.product.brand,
                manufacturer: line.product.manufacturer,
                color: pick(line.product.color, lang),
                size: pick(line.product.size, lang),
                image:
                  line.product.image === null
                    ? null
                    : this.catalog.imageRef(line.product.image),
              },
      })),
      accessories: Object.fromEntries(
        Object.entries(snapshot.pricing.accessories ?? {}).map(
          ([key, name]) => [key, pick(name, lang)],
        ),
      ),
      totals: snapshot.estimate.totals,
      warnings: snapshot.estimate.warnings,
      exchangeRate: snapshot.pricing.exchangeRate,
      cuts: snapshot.cuts,
      risks: risksOf(snapshot, lang),
      priceStatus,
      versions: [...versions]
        .sort((a, b) => b.number - a.number)
        .map((item) => ({
          number: item.number,
          createdAt: item.createdAt.toISOString(),
          totalUsdCents: item.totalUsdCents,
          expired: isExpired(item.expiresAt, now),
        })),
    };
  }
}
