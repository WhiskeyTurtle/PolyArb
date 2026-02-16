export const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

export const nowMs = (): number => Date.now();

export const nowIso = (): string => new Date().toISOString();
