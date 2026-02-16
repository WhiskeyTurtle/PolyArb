import { sleep } from "./time.js";

export interface RetryOptions {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  jitterMs: number;
  shouldRetry?: (error: unknown) => boolean;
}

export const defaultRetryOptions: RetryOptions = {
  maxAttempts: 5,
  baseDelayMs: 250,
  maxDelayMs: 5_000,
  jitterMs: 150,
};

const computeDelay = (attempt: number, options: RetryOptions): number => {
  const exp = Math.min(options.baseDelayMs * 2 ** (attempt - 1), options.maxDelayMs);
  const jitter = Math.random() * options.jitterMs;
  return Math.floor(exp + jitter);
};

export async function withRetry<T>(
  fn: () => Promise<T>,
  options: RetryOptions = defaultRetryOptions,
): Promise<T> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= options.maxAttempts; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt >= options.maxAttempts) {
        break;
      }
      if (options.shouldRetry && !options.shouldRetry(error)) {
        break;
      }
      const delayMs = computeDelay(attempt, options);
      await sleep(delayMs);
    }
  }

  throw lastError;
}
