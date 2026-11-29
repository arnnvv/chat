import { serve } from "@hono/node-server";

import { createApp } from "@/app";
import { createServices } from "@/services";

const port = Number(new URL(process.env.API_ORIGIN ?? "").port || 8787);
serve({ fetch: createApp(createServices()).fetch, port });
console.log(`API listening on http://localhost:${port}`);
