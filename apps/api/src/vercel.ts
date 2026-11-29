import { getRequestListener } from "@hono/node-server";

import { createApp } from "@/app";
import { createServices } from "@/services";

export default getRequestListener(createApp(createServices()).fetch);
