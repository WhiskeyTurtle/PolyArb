const SCALE = 1_000_000;

export const toMicros = (value: number): number => Math.round(value * SCALE);

export const fromMicros = (value: number): number => value / SCALE;

export const add = (a: number, b: number): number => fromMicros(toMicros(a) + toMicros(b));

export const sum = (values: number[]): number =>
  fromMicros(values.reduce((acc, next) => acc + toMicros(next), 0));

export const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

export const round = (value: number, decimals = 6): number => {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
};
