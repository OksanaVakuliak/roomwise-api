import type {
  CutLayerSource,
  EstimateLine,
  LayerBinding,
  LineComponent,
  PricingOption,
  RoomConfiguration,
} from '../schemas';
import type { DraftPrep } from './drafts';

export interface Priced {
  readonly amountCents: number | null;
  readonly sources: CutLayerSource[];
}

export const UNPRICED: Priced = { amountCents: null, sources: [] };

export interface OptionSlot {
  readonly room: RoomConfiguration;
  readonly share: number;
}

const WEIGHT_TOLERANCE = 1e-9;

function claimKey(binding: LayerBinding | null): string | null {
  switch (binding?.kind) {
    case 'ACCESSORY':
      return `ACCESSORY:${binding.coefficientKey}`;
    case 'PREP':
      return 'PREP';
    case 'BASE':
      return 'BASE';
    case 'FINISH':
      return 'FINISH';
    default:
      return null;
  }
}

function summarize(
  lineId: string,
  components: readonly LineComponent[],
): Priced {
  if (components.length === 0) {
    return UNPRICED;
  }
  const kinds = [...new Set(components.map((component) => component.kind))];
  return {
    amountCents: components.reduce((sum, item) => sum + item.amountCents, 0),
    sources: kinds.map((component) => ({ lineId, component })),
  };
}

function isClaimed(component: LineComponent, claims: ReadonlySet<string>) {
  if (component.kind === 'ACCESSORY') {
    return claims.has(`ACCESSORY:${component.coefficientKey}`);
  }
  return component.kind === 'PREP' && claims.has('PREP');
}

function prepPriced(lineId: string, amountCents: number): Priced {
  return { amountCents, sources: [{ lineId, component: 'PREP' }] };
}

function withPrepShare(
  priced: Priced,
  prep: DraftPrep,
  amountCents: number,
): Priced {
  if (amountCents === 0) {
    return priced;
  }
  return {
    amountCents: (priced.amountCents ?? 0) + amountCents,
    sources: [...priced.sources, { lineId: prep.lineId, component: 'PREP' }],
  };
}

function priceWithPrep(
  line: EstimateLine,
  components: readonly LineComponent[],
  bindings: readonly (LayerBinding | null)[],
  keys: readonly (string | null)[],
  prep: DraftPrep,
): Priced[] {
  const claims = new Set(keys.filter((key) => key !== null));
  const baseCents = claims.has('BASE') ? prep.plasterCents : 0;
  const prepCents = prep.restCents + prep.plasterCents - baseCents;
  const finishCents = claims.has('PREP') ? 0 : prepCents;
  return bindings.map((binding, index) => {
    const key = keys[index];
    if (binding === null || key === null || keys.indexOf(key) !== index) {
      return UNPRICED;
    }
    switch (binding.kind) {
      case 'BASE':
        return prepPriced(prep.lineId, baseCents);
      case 'PREP':
        return prepPriced(prep.lineId, prepCents);
      case 'ACCESSORY':
        return summarize(
          line.id,
          components.filter(
            (item) =>
              item.kind === 'ACCESSORY' &&
              item.coefficientKey === binding.coefficientKey,
          ),
        );
      default:
        return withPrepShare(
          summarize(
            line.id,
            components.filter(
              (item) => item.kind !== 'PREP' && !isClaimed(item, claims),
            ),
          ),
          prep,
          finishCents,
        );
    }
  });
}

export function priceMaterialBindings(
  line: EstimateLine | undefined,
  bindings: readonly (LayerBinding | null)[],
  prep?: DraftPrep,
): Priced[] {
  const components = line?.status === 'OK' ? line.components : undefined;
  if (line === undefined || components === undefined) {
    return bindings.map(() => UNPRICED);
  }
  const keys = bindings.map(claimKey);
  if (prep !== undefined) {
    return priceWithPrep(line, components, bindings, keys, prep);
  }
  const claims = new Set(keys.filter((key) => key !== null));
  return bindings.map((binding, index) => {
    const key = keys[index];
    if (
      binding === null ||
      key === null ||
      key === 'BASE' ||
      keys.indexOf(key) !== index
    ) {
      return UNPRICED;
    }
    switch (binding.kind) {
      case 'ACCESSORY':
        return summarize(
          line.id,
          components.filter(
            (item) =>
              item.kind === 'ACCESSORY' &&
              item.coefficientKey === binding.coefficientKey,
          ),
        );
      case 'PREP':
        return summarize(
          line.id,
          components.filter((item) => item.kind === 'PREP'),
        );
      default:
        return summarize(
          line.id,
          components.filter((item) => !isClaimed(item, claims)),
        );
    }
  });
}

export function allocateByWeight(
  amountCents: number,
  weights: readonly number[],
): number[] {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const exact = weights.map((weight) => (amountCents * weight) / total);
  const parts = exact.map((value) => Math.floor(value + WEIGHT_TOLERANCE));
  const remainder = amountCents - parts.reduce((sum, part) => sum + part, 0);
  exact
    .map((value, index) => ({ index, fraction: value - (parts[index] ?? 0) }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index)
    .slice(0, remainder)
    .forEach(({ index }) => {
      parts[index] = (parts[index] ?? 0) + 1;
    });
  return parts;
}

function roomWeight(unit: PricingOption['unit'], room: RoomConfiguration) {
  return unit === 'ROOM_SQM' ? room.lengthM * room.widthM : 1;
}

export function allocateOption(
  option: PricingOption,
  amountCents: number,
  rooms: readonly RoomConfiguration[],
  slots: readonly OptionSlot[],
): (number | null)[] {
  const roomParts = allocateByWeight(
    amountCents,
    rooms.map((room) => roomWeight(option.unit, room)),
  );
  const result: (number | null)[] = slots.map(() => null);
  rooms.forEach((room, roomIndex) => {
    const indexes = slots.flatMap((slot, index) =>
      slot.room.clientId === room.clientId ? [index] : [],
    );
    const parts = allocateByWeight(
      roomParts[roomIndex] ?? 0,
      indexes.map((index) => slots[index]?.share ?? 0),
    );
    indexes.forEach((slotIndex, position) => {
      result[slotIndex] = parts[position] ?? 0;
    });
  });
  return result;
}
