import { EventEmitter } from "node:events";

export class StrictEventEmitter<T extends { [K in keyof T]: unknown[] }> extends EventEmitter {
  public onTyped<K extends keyof T>(event: K, listener: (...args: T[K]) => void): this {
    return super.on(event as string, listener);
  }

  public offTyped<K extends keyof T>(event: K, listener: (...args: T[K]) => void): this {
    return super.off(event as string, listener);
  }

  public emitTyped<K extends keyof T>(event: K, ...args: T[K]): boolean {
    return super.emit(event as string, ...args);
  }
}
