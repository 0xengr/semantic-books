import { createApp } from "./app";
import { createApiContext } from "./context";

const port = Number(process.env.PORT ?? 3001);

try {
  const context = await createApiContext();
  const server = Bun.serve({
    port,
    hostname: process.env.API_HOST ?? "0.0.0.0",
    fetch: createApp(context).fetch,
  });

  console.log(`API listening on http://localhost:${server.port}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
