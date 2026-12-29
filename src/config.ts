/** Reads an env var or throws — used for config that must exist at startup. */
function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

/** Reads an env var with a default fallback for non-critical settings. */
function optional(name: string, fallback: string): string {
  return process.env[name] || fallback;
}

export const config = {
  port: parseInt(optional("PORT", "3000"), 10),
  nodeEnv: optional("NODE_ENV", "development"),

  // Signal
  signalApiUrl: required("SIGNAL_API_URL"),
  signalBotNumber: required("SIGNAL_BOT_NUMBER"),
  userPhoneNumber: required("USER_PHONE_NUMBER"),
  userSignalUuid: required("USER_SIGNAL_UUID"),

  // Google Sheets
  googleServiceAccountEmail: required("GOOGLE_SERVICE_ACCOUNT_EMAIL"),
  googlePrivateKey: required("GOOGLE_PRIVATE_KEY").replace(/\\n/g, "\n"), // env vars store literal \n; convert to real newlines for PEM
  googleSheetId: required("GOOGLE_SHEET_ID"),

  // Anthropic
  anthropicApiKey: required("ANTHROPIC_API_KEY"),

  // Timezone
  tz: optional("TZ", "UTC"),

  // Task areas Claude may assign when extracting a task
  taskAreas: optional("TASK_AREAS", "Health,Hobbies,House,Misc")
    .split(",")
    .map((area) => area.trim())
    .filter(Boolean),
} as const;

export type Config = typeof config;
