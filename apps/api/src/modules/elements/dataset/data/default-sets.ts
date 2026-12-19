import type { ElementKind } from '@roomwise/calc-engine';
import type { SeedElementDefaultSet } from '../elements-dataset.schema';
import { elementTypeIds } from './element-types';

const item = (kind: ElementKind, quantity = 1) => ({
  elementTypeId: elementTypeIds[kind],
  quantity,
});

const livingItems = [
  item('DOOR_INTERIOR'),
  item('WINDOW'),
  item('SKIRTING_FLOOR'),
  item('SKIRTING_CEILING'),
  item('CASING'),
  item('WINDOW_SILL'),
];

export const defaultSets: SeedElementDefaultSet[] = [
  { roomTypeCode: 'LIVING_ROOM', items: livingItems },
  { roomTypeCode: 'BEDROOM', items: livingItems },
  { roomTypeCode: 'KITCHEN', items: livingItems },
  { roomTypeCode: 'KITCHEN_LIVING', items: livingItems },
  {
    roomTypeCode: 'BATHROOM',
    items: [item('DOOR_INTERIOR'), item('CASING')],
  },
  {
    roomTypeCode: 'HALLWAY',
    items: [
      item('DOOR_INTERIOR'),
      item('SKIRTING_FLOOR'),
      item('SKIRTING_CEILING'),
      item('CASING'),
    ],
  },
  {
    roomTypeCode: 'STORAGE',
    items: [item('DOOR_INTERIOR'), item('CASING')],
  },
];
