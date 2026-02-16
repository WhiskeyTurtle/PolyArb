import pino, { type LoggerOptions } from "pino";

export interface LoggerConfig {
  level: string;
  pretty: boolean;
  name: string;
}

export const createLogger = (config: LoggerConfig) => {
  const options: LoggerOptions = {
    name: config.name,
    level: config.level,
  };

  if (config.pretty) {
    return pino(options, pino.transport({
      target: "pino-pretty",
      options: {
        colorize: false,
        translateTime: "SYS:standard",
      },
    }));
  }

  return pino(options);
};
