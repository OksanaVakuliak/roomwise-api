import type { PricingData, RoomConfiguration, RoomSelection } from '../schemas';
import type { MeasuredSurface } from './room';
import { areaShareOf, isShareSurface, surfaceShares } from './share';

type PrepData = Pick<PricingData, 'categories' | 'products' | 'materialTypes'>;

export interface SelectionPrep {
  readonly share: number;
  readonly plaster: boolean;
  readonly putty: boolean;
}

export interface SurfacePrepShares {
  readonly plaster: number;
  readonly putty: number;
}

export function selectionPrep(
  data: PrepData,
  room: RoomConfiguration,
  selection: RoomSelection,
): SelectionPrep {
  const category = data.categories.find(
    (item) => item.id === selection.categoryId,
  );
  const materialTypeId = data.products.find(
    (item) => item.id === selection.productId,
  )?.materialTypeId;
  const prep =
    data.materialTypes.find((item) => item.id === materialTypeId)
      ?.surfacePrep ?? 'FULL';
  const shared =
    category !== undefined &&
    isShareSurface(category.surface) &&
    surfaceShares(room, category.surface, data.categories).shared;
  return {
    share: shared ? areaShareOf(selection) : 1,
    plaster: prep === 'FULL',
    putty: prep !== 'NONE' && category?.requiresPutty === true,
  };
}

export function prepSharesOn(
  data: PrepData,
  room: RoomConfiguration,
  surface: MeasuredSurface,
): SurfacePrepShares {
  const shared =
    isShareSurface(surface) &&
    surfaceShares(room, surface, data.categories).shared;
  const selected = room.selections
    .filter(
      (selection) =>
        (selection.productId !== null || !shared) &&
        data.categories.find((item) => item.id === selection.categoryId)
          ?.surface === surface,
    )
    .map((selection) => selectionPrep(data, room, selection));
  if (selected.length === 0) {
    return { plaster: 1, putty: 1 };
  }
  const shareOf = (flag: 'plaster' | 'putty') =>
    Math.min(
      1,
      selected.reduce((sum, item) => sum + (item[flag] ? item.share : 0), 0),
    );
  return { plaster: shareOf('plaster'), putty: shareOf('putty') };
}
