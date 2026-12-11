import type { Instrumentation } from "next";

// Every server error (pages, server actions, API routes) is logged and emailed to the owner.
// See src/lib/monitor.ts for grouping and the email rate limit.
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { reportError } = await import("./lib/monitor");
  await reportError(err, { kind: context.routeType, path: request.path.split("?")[0], route: context.routePath });
};

