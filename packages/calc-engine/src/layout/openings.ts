import {
  DEFAULT_SWING,
  type ElementConstraints,
  type ElementType,
  type OpeningKind,
  type PlacedOpening,
  type RoomElement,
  type SizeRange,
  type SkippedReason,
} from '../schemas';
import { NO_CONSTRAINTS } from './free-spans';
import { elementGroup, kindTraits } from './kinds';

export type Candidate = {
  element: RoomElement;
  type: ElementType & { kind: OpeningKind };
  constraints: ElementConstraints;
  bottomMm: number;
  widthMm: number;
  heightMm: number;
};

export type Rejected = {
  element: RoomElement;
  type: ElementType;
  reason: SkippedReason;
};

export const isCandidate = (entry: Candidate | Rejected): entry is Candidate =>
  !('reason' in entry);

const clamp = (value: number, range: SizeRange) =>
  Math.min(Math.max(value, range.min), range.max);

function fittingHeight(
  element: RoomElement,
  type: ElementType,
  limit: number,
): number | null {
  const heights = element.size
    ? [clamp(element.size.heightMm, type.heightMm)]
    : [type.heightMm.default, type.heightMm.min];
  return heights.find((height) => height <= limit) ?? null;
}

export function toCandidate(
  element: RoomElement,
  type: ElementType,
  roomHeightMm: number,
): Candidate | Rejected | null {
  if (elementGroup(type.kind) !== 'OPENING') {
    return null;
  }
  const constraints = type.constraints ?? NO_CONSTRAINTS;
  const bottomMm =
    type.kind === 'WINDOW' && element.placement
      ? element.placement.bottomMm
      : type.bottomMm;
  const heightMm = fittingHeight(
    element,
    type,
    roomHeightMm - constraints.minTopGapMm - bottomMm,
  );
  if (heightMm === null) {
    return { element, type, reason: 'TOO_LOW' };
  }
  return {
    element,
    type: type as Candidate['type'],
    constraints,
    bottomMm,
    widthMm: element.size
      ? clamp(element.size.widthMm, type.widthMm)
      : type.widthMm.default,
    heightMm,
  };
}

export function toPlacedOpening(
  { element, type, bottomMm, heightMm }: Candidate,
  spot: { wall: PlacedOpening['wall']; offset: number; width: number },
  casingType: ElementType | undefined,
  sillType: ElementType | undefined,
): PlacedOpening {
  const traits = kindTraits(type.kind);
  return {
    clientId: element.clientId,
    typeId: type.id,
    kind: type.kind,
    wall: spot.wall,
    offsetMm: spot.offset,
    bottomMm,
    widthMm: spot.width,
    heightMm,
    depthMm: type.depthMm,
    reduced:
      !element.size &&
      (spot.width < type.widthMm.default || heightMm < type.heightMm.default),
    casing:
      traits.hasCasing && casingType
        ? { widthMm: casingType.widthMm.default, depthMm: casingType.depthMm }
        : null,
    sill:
      traits.hasSill && sillType
        ? { depthMm: sillType.depthMm, thicknessMm: sillType.heightMm.default }
        : null,
    swing:
      traits.swing === 'NONE' ? null : { ...(element.swing ?? DEFAULT_SWING) },
  };
}
