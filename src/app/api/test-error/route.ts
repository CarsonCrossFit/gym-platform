// Local tests only: throws so the error alert path (src/instrumentation.ts) can be checked. 404 in production.
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  if (process.env.NODE_ENV === "production") return new Response("Not found", { status: 404 });
  const tag = new URL(req.url).searchParams.get("tag") ?? "x";
  throw new Error(`UAT test error ${tag}`);
}
