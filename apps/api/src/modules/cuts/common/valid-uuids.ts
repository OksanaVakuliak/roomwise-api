import { z } from 'zod';

const uuidSchema = z.uuid();

export function validUuids(ids: string[]): string[] {
  return ids.filter((id) => uuidSchema.safeParse(id).success);
}
