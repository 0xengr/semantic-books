import { Hono } from "hono";
import { createApiContext, type ApiContext } from "./context";
import { createBooksRoutes } from "./routes/books";
import { createCategoriesRoutes } from "./routes/categories";

export type ApiContextInput =
  | ApiContext
  | (() => ApiContext | Promise<ApiContext>);

export function createApp(context: ApiContextInput): Hono {
  const resolveContext =
    typeof context === "function" ? context : () => context;
  const app = new Hono();

  app.get("/health", (c) => c.json({ status: "ok" }));
  app.route("/api/books", createBooksRoutes(resolveContext));
  app.route("/api/categories", createCategoriesRoutes(resolveContext));

  return app;
}

let defaultContextPromise: Promise<ApiContext> | null = null;

function resolveDefaultContext(): Promise<ApiContext> {
  if (defaultContextPromise === null) {
    defaultContextPromise = createApiContext().catch((error) => {
      defaultContextPromise = null;
      throw error;
    });
  }
  return defaultContextPromise;
}

export const app = createApp(resolveDefaultContext);

export default app;
