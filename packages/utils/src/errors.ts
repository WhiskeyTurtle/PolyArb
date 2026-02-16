export class FatalConfigurationError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = "FatalConfigurationError";
  }
}

export class TemporaryApiError extends Error {
  public readonly statusCode?: number;

  public constructor(message: string, statusCode?: number) {
    super(message);
    this.name = "TemporaryApiError";
    this.statusCode = statusCode;
  }
}

export class RiskHaltError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = "RiskHaltError";
  }
}
