import { COMPAT_ATTRIBUTES } from '@roomwise/calc-engine';
import { describe, expect, it } from 'vitest';
import { COMPAT_KEYS } from './product-compat-attributes';

describe('COMPAT_KEYS', () => {
  it('covers every calc-engine compat attribute stored in compatAttributes', () => {
    expect([...COMPAT_KEYS].sort()).toEqual(
      COMPAT_ATTRIBUTES.filter(
        (attribute) => attribute !== 'heatedFloorCompatible',
      ).sort(),
    );
  });
});
