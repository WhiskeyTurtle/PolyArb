export interface TokenBucketOptions {
  capacity: number;
  refillPerSecond: number;
}

export class TokenBucket {
  private readonly capacity: number;

  private readonly refillPerMs: number;

  private tokens: number;

  private lastRefillMs: number;

  public constructor(options: TokenBucketOptions) {
    this.capacity = options.capacity;
    this.refillPerMs = options.refillPerSecond / 1_000;
    this.tokens = options.capacity;
    this.lastRefillMs = Date.now();
  }

  private refill(nowMs: number): void {
    const elapsed = Math.max(0, nowMs - this.lastRefillMs);
    this.tokens = Math.min(this.capacity, this.tokens + elapsed * this.refillPerMs);
    this.lastRefillMs = nowMs;
  }

  public tryConsume(tokens = 1): boolean {
    const now = Date.now();
    this.refill(now);
    if (this.tokens >= tokens) {
      this.tokens -= tokens;
      return true;
    }
    return false;
  }

  public waitTimeMs(tokens = 1): number {
    const now = Date.now();
    this.refill(now);
    if (this.tokens >= tokens) {
      return 0;
    }
    const deficit = tokens - this.tokens;
    return Math.ceil(deficit / this.refillPerMs);
  }
}

export class EndpointRateLimiter {
  private readonly buckets: Map<string, TokenBucket>;

  public constructor(config: Record<string, TokenBucketOptions>) {
    this.buckets = new Map(Object.entries(config).map(([key, value]) => [key, new TokenBucket(value)]));
  }

  public async acquire(category: string, tokens = 1): Promise<void> {
    const bucket = this.buckets.get(category);
    if (!bucket) {
      return;
    }

    while (!bucket.tryConsume(tokens)) {
      const wait = bucket.waitTimeMs(tokens);
      await new Promise<void>((resolve) => setTimeout(resolve, Math.max(wait, 10)));
    }
  }
}
