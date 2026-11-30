const appEnv = (process.env.APP_ENV ?? "demo").toLowerCase();
if (appEnv !== "demo" && appEnv !== "live") throw new Error("APP_ENV must be 'demo' or 'live'");
const demoMode = process.env.DEMO_MODE === "true";
if (appEnv === "live" && demoMode) {
  // Safety lock: a live app must never show codes on screen or offer the demo picker.
  throw new Error("DEMO_MODE=true is not allowed when APP_ENV=live. Refusing to start.");
}

export const config = {
  appEnv: appEnv as "demo" | "live",
  demoMode,
  port: Number(process.env.PORT ?? 5000),
  databaseUrl: process.env.DATABASE_URL ?? "postgres://hbt:hbt@localhost:5432/heybigtruck",
  isProd: process.env.NODE_ENV === "production",
  sessionDays: 14,
  otpMinutes: 10,
  otpMaxAttempts: 5,
  uploadDir: process.env.UPLOAD_DIR ?? "uploads",
  maxUploadBytes: 5 * 1024 * 1024,
  twilio: {
    sid: process.env.TWILIO_ACCOUNT_SID ?? "",
    token: process.env.TWILIO_AUTH_TOKEN ?? "",
    verifySid: process.env.TWILIO_VERIFY_SERVICE_SID ?? "",
  },
};
