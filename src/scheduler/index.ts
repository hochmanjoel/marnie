import cron from "node-cron";
import { sendBriefing, sendGroomingReminder } from "../handlers/briefing";
import { pingSignalApi } from "../signal/client";
import { config } from "../config";

// Tracks when Signal API first became unreachable, for duration-based alerting
let signalDownSince: number | null = null;

/** Register all recurring cron jobs. */
export async function startCronJobs(): Promise<void> {
  // 9am daily briefing
  cron.schedule("0 9 * * *", async () => {
    console.log("[scheduler] Firing 9am briefing");
    await sendBriefing();
  }, { timezone: config.tz });

  // Sunday noon grooming reminder
  cron.schedule("0 12 * * 0", async () => {
    console.log("[scheduler] Firing Sunday grooming reminder");
    await sendGroomingReminder();
  }, { timezone: config.tz });

  // Every 60s: Signal health check
  cron.schedule("* * * * *", async () => {
    const healthy = await pingSignalApi();
    if (healthy) {
      if (signalDownSince) {
        console.log("[health] Signal API recovered");
        signalDownSince = null;
      }
    } else {
      if (!signalDownSince) {
        signalDownSince = Date.now();
        console.error("[health] Signal API unreachable");
      } else {
        const downMinutes = (Date.now() - signalDownSince) / 60_000;
        if (downMinutes > 5) {
          console.error(`[health] Signal API down for ${Math.round(downMinutes)} minutes`);
        }
      }
    }
  });

  console.log("[scheduler] Cron jobs registered");
}
