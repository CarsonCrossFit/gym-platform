import { brandPicture, fullBrand } from "@/lib/brand-pictures";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The gym's logo or app icon as a picture (public: it shows on the sign-in page and the app anyway).
 * Links carry ?v=<fingerprint>, so a matching request is cached for a year and the database is asked once per picture.
 */
export async function GET(req: Request, { params }: { params: Promise<{ gym: string; kind: string }> }) {
  const { gym, kind } = await params;
  if (!UUID.test(gym) || (kind !== "logo" && kind !== "icon")) return new Response("Not found", { status: 404 });
  const pic = brandPicture(await fullBrand(gym), kind);
  if (!pic) return new Response("Not found", { status: 404, headers: { "cache-control": "public, max-age=60" } });
  const asked = new URL(req.url).searchParams.get("v");
  return new Response(new Uint8Array(pic.bytes), {
    headers: {
      "content-type": pic.type,
      // an old link (picture changed since) gets today's picture, but only for a short while
      "cache-control": asked === pic.version ? "public, max-age=31536000, immutable" : "public, max-age=300",
      "x-content-type-options": "nosniff",
      // an uploaded SVG opened on its own can't run anything
      "content-security-policy": "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox",
    },
  });
}
