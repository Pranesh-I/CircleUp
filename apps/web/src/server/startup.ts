import "server-only";
import { config, ConfigurationError } from "./config";

/** Stop the process on missing or unsafe configuration, instead of answering every request with an error. */
export function requireConfig(): void {
  try {
    config();
  } catch (error) {
    if (!(error instanceof ConfigurationError)) throw error;
    console.error(`configuration error: ${error.message}`);
    process.exit(2);
  }
}
