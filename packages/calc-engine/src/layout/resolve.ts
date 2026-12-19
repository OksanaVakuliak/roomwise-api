import type {
  ElementCatalog,
  ElementType,
  RoomElement,
  RoomTypeCode,
} from '../schemas';
import { ELEMENT_KINDS, elementGroup } from './kinds';

export function resolveRoomElements(
  room: { roomTypeCode: RoomTypeCode; elements?: RoomElement[] | null },
  catalog: ElementCatalog,
): RoomElement[] {
  const known = new Set(catalog.types.map((type) => type.id));
  if (room.elements) {
    return room.elements.filter((element) => known.has(element.typeId));
  }
  const set = catalog.defaultSets.find(
    (candidate) => candidate.roomTypeCode === room.roomTypeCode,
  );
  if (!set) {
    return [];
  }
  const typesById = new Map(catalog.types.map((type) => [type.id, type]));
  const items = set.items
    .flatMap((item) => {
      const type = typesById.get(item.elementTypeId);
      return type ? [{ type, quantity: item.quantity }] : [];
    })
    .sort(
      (a, b) =>
        ELEMENT_KINDS.indexOf(a.type.kind) - ELEMENT_KINDS.indexOf(b.type.kind),
    );
  return items.flatMap(({ type, quantity }) =>
    defaultEntries(type, elementGroup(type.kind) === 'OPENING' ? quantity : 1),
  );
}

function defaultEntries(type: ElementType, quantity: number): RoomElement[] {
  return Array.from({ length: quantity }, (_, index) => ({
    clientId: `default:${type.kind}:${index + 1}`,
    typeId: type.id,
    origin: 'DEFAULT',
  }));
}
