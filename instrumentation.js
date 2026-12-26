export async function register() {
  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    process.env.NEXT_PHASE !== "phase-production-build" &&
    process.env.SMTP_HOST &&
    process.env.BRICK_DEMO !== "1"
  ) {
    const { startMailer } = await import("./mail.mjs");
    const { database } = await import("./db.mjs");
    startMailer(database);
  }
}
