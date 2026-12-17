import type { CompatAttribute } from '@roomwise/calc-engine';
import type { Prisma } from '../../../generated/prisma/client';
import { productMaxWeightKgSqmSchema } from './dto/create-product.schema';

export interface ProductCompatValues {
  moistureResistant: boolean | null;
  maxWeightKgSqm: number | null;
}

export type ProductCompatPatch = {
  [K in keyof ProductCompatValues]?: ProductCompatValues[K] | undefined;
};

export const COMPAT_KEYS = [
  'moistureResistant',
  'maxWeightKgSqm',
] as const satisfies readonly Exclude<
  CompatAttribute,
  'heatedFloorCompatible'
>[];

function toPlainObject(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function parseCompatAttributes(value: unknown): ProductCompatValues {
  const { moistureResistant, maxWeightKgSqm } = toPlainObject(value);
  const weight = productMaxWeightKgSqmSchema.safeParse(maxWeightKgSqm);

  return {
    moistureResistant:
      typeof moistureResistant === 'boolean' ? moistureResistant : null,
    maxWeightKgSqm: weight.success ? weight.data : null,
  };
}

export function hasCompatPatch(patch: ProductCompatPatch): boolean {
  return COMPAT_KEYS.some((key) => patch[key] !== undefined);
}

export function mergeCompatAttributes(
  existing: unknown,
  patch: ProductCompatPatch,
): Prisma.InputJsonObject {
  const merged: Record<string, unknown> = { ...toPlainObject(existing) };

  for (const key of COMPAT_KEYS) {
    const value = patch[key];
    if (value === null) {
      delete merged[key];
    } else if (value !== undefined) {
      merged[key] = value;
    }
  }

  return merged as Prisma.InputJsonObject;
}
