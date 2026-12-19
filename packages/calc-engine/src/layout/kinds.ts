import {
  type ElementKind,
  ElementKindSchema,
  type OpeningKind,
  OpeningKindSchema,
} from '../schemas';

export const ELEMENT_KINDS: readonly ElementKind[] = ElementKindSchema.options;
export const OPENING_KINDS: readonly OpeningKind[] = OpeningKindSchema.options;

export function elementGroup(kind: ElementKind): 'OPENING' | 'FINISH' {
  return OpeningKindSchema.safeParse(kind).success ? 'OPENING' : 'FINISH';
}

export type KindTraits = {
  breaksFloorSkirting: boolean;
  hasCasing: boolean;
  hasSill: boolean;
  swing: 'HINGED' | 'SLIDING' | 'NONE';
};

const DOORS: readonly ElementKind[] = [
  'DOOR_INTERIOR',
  'DOOR_ENTRANCE',
  'DOOR_SLIDING',
];

export function kindTraits(kind: ElementKind): KindTraits {
  const isDoor = DOORS.includes(kind);
  const isOpening = elementGroup(kind) === 'OPENING';
  let swing: KindTraits['swing'] = 'NONE';
  if (kind === 'DOOR_SLIDING') {
    swing = 'SLIDING';
  } else if (isOpening && kind !== 'WINDOW' && kind !== 'ARCH') {
    swing = 'HINGED';
  }
  return {
    breaksFloorSkirting: isDoor || kind === 'ARCH' || kind === 'BALCONY_BLOCK',
    hasCasing: isDoor,
    hasSill: kind === 'WINDOW' || kind === 'BALCONY_BLOCK',
    swing,
  };
}
