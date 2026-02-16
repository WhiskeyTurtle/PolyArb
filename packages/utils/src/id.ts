import { randomUUID } from "node:crypto";

export const correlationId = (): string => randomUUID();

export const idempotencyKey = (prefix: string): string => `${prefix}-${randomUUID()}`;
