import type { DisplayUnit } from '@/src/types/cad';

export const DISPLAY_UNITS: DisplayUnit[] = ['mm', 'cm', 'm', 'in'];

const UNIT_FACTOR: Record<DisplayUnit, number> = {
  mm: 1,
  cm: 0.1,
  m: 0.001,
  in: 1 / 25.4,
};

const UNIT_DECIMALS: Record<DisplayUnit, number> = {
  mm: 2,
  cm: 3,
  m: 4,
  in: 3,
};

export function convertFromMm(valueMm: number, unit: DisplayUnit): number {
  return valueMm * UNIT_FACTOR[unit];
}

export function formatLengthFromMm(valueMm: number, unit: DisplayUnit, decimals?: number): string {
  const digits = decimals ?? UNIT_DECIMALS[unit];
  return `${convertFromMm(valueMm, unit).toFixed(digits)} ${unit}`;
}

export function formatScalarFromMm(valueMm: number, unit: DisplayUnit, decimals?: number): string {
  const digits = decimals ?? UNIT_DECIMALS[unit];
  return convertFromMm(valueMm, unit).toFixed(digits);
}
