import { config } from "./config";
import { VERSION } from "./version";
import { handleWebhook } from "./signal/webhook";
import { flush as flushLogger } from "./logger";
import * as datastore from "./datastore";
import { setHandler } from "./router";
import { handleCapture } from "./handlers/capture";
import { handleComplete } from "./handlers/complete";
import { handleFeedback } from "./handlers/feedback";
import { handleList } from "./handlers/list";
import { handleEdit } from "./handlers/edit";
import { handleDelete } from "./handlers/delete";
import { handleProductFeedback } from "./handlers/product-feedback";
import { handleUndo } from "./handlers/undo";
import { handleSync } from "./handlers/sync";
import { handleHelp } from "./handlers/help";
import { handleVersion } from "./handlers/version";
import { handleConversation } from "./handlers/conversation";
import { startCronJobs } from "./scheduler";

let shuttingDown = false; // gate to reject new requests during shutdown
let initialized = false; // gate to reject requests before datastore is ready

const server = Bun.serve({
  port: config.port,
  async fetch(req) {
    const url = new URL(req.url);

    if (url.pathname === "/health" && req.method === "GET") {
      return new Response("ok", { status: 200 });
    }

    if (url.pathname === "/api/signal/webhook" && req.method === "POST") {
      if (shuttingDown || !initialized) {
        return new Response("not ready", { status: 503 });
      }
      let body;
      try {
        body = await req.json();
      } catch {
        return new Response("bad request", { status: 400 });
      }
      // Fire-and-forget: ack Signal immediately, process message in background
      handleWebhook(body as any).catch((err) => {
        console.error("[webhook] Error:", err);
      });
      return new Response("ok", { status: 200 });
    }

    return new Response("not found", { status: 404 });
  },
});

console.log(`[marnie] v${VERSION} running on port ${server.port} (${config.nodeEnv})`);

// Map intent names to handler functions so the router can dispatch by intent
setHandler("capture", handleCapture);
setHandler("complete", handleComplete);
setHandler("feedback", handleFeedback);
setHandler("list", handleList);
setHandler("edit", handleEdit);
setHandler("delete", handleDelete);
setHandler("product_feedback", handleProductFeedback);
setHandler("undo", handleUndo);
setHandler("sync", handleSync);
setHandler("help", handleHelp);
setHandler("version", handleVersion);
setHandler("conversation", handleConversation);

// Datastore must be ready before cron jobs run; IIFE avoids top-level await
(async () => {
  try {
    await datastore.init();
    console.log("[marnie] Datastore connected");
    initialized = true;
    await startCronJobs();
  } catch (err) {
    console.error("[marnie] Startup failed:", err);
  }
})();

// Graceful shutdown
process.on("SIGTERM", async () => {
  console.log("[marnie] SIGTERM received, shutting down...");
  shuttingDown = true;
  await flushLogger();
  server.stop();
  process.exit(0);
});

process.on("SIGINT", async () => {
  console.log("[marnie] SIGINT received, shutting down...");
  shuttingDown = true;
  await flushLogger();
  server.stop();
  process.exit(0);
});
