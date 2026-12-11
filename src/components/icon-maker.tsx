"use client";
import { useEffect, useMemo, useState } from "react";

/**
 * Makes the phone app icon from the gym's logo, right in the browser:
 * finds the logo's own background color and where the artwork sits, then centers it on a full square
 * at the size the owner picks. Shows how it looks on an iPhone (rounded square) and Android (circle),
 * at real home-screen size, with the name label under it. The picked icon goes to the server as a PNG.
 */
type Look = { bg: string; box: [number, number, number, number]; transparent: boolean };

const N = 256; // analysis size

function analyse(img: HTMLImageElement): Look {
  const c = document.createElement("canvas");
  c.width = c.height = N;
  const x = c.getContext("2d", { willReadFrequently: true })!;
  const r = Math.min(N / img.naturalWidth, N / img.naturalHeight);
  const w = img.naturalWidth * r, h = img.naturalHeight * r;
  x.drawImage(img, (N - w) / 2, (N - h) / 2, w, h);
  const d = x.getImageData(0, 0, N, N).data;
  // the edge of the picture tells us its background
  const edge: number[][] = [];
  for (let i = 0; i < N; i += 4) for (const [px, py] of [[i, 0], [i, N - 1], [0, i], [N - 1, i]]) {
    const k = (py * N + px) * 4;
    edge.push([d[k], d[k + 1], d[k + 2], d[k + 3]]);
  }
  const clear = edge.filter((p) => p[3] < 40).length;
  const transparent = clear > edge.length / 2;
  let bg = [255, 255, 255];
  if (!transparent) {
    const solid = edge.filter((p) => p[3] >= 40);
    const mid = (j: number) => solid.map((p) => p[j]).sort((a, b) => a - b)[Math.floor(solid.length / 2)];
    bg = [mid(0), mid(1), mid(2)];
  }
  let x0 = N, y0 = N, x1 = -1, y1 = -1;
  for (let py = 0; py < N; py++) for (let px = 0; px < N; px++) {
    const k = (py * N + px) * 4;
    if (d[k + 3] < 40) continue;
    if (!transparent && Math.abs(d[k] - bg[0]) + Math.abs(d[k + 1] - bg[1]) + Math.abs(d[k + 2] - bg[2]) < 45) continue;
    if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py;
  }
  if (x1 < 0) { x0 = 0; y0 = 0; x1 = N - 1; y1 = N - 1; }
  // back to the logo's own pixels
  const ox = (N - w) / 2, oy = (N - h) / 2;
  const box: [number, number, number, number] = [(x0 - ox) / r, (y0 - oy) / r, (x1 + 1 - ox) / r, (y1 + 1 - oy) / r];
  const hex = "#" + bg.map((v) => v.toString(16).padStart(2, "0")).join("");
  return { bg: hex, box, transparent };
}

/** zoom 1 = the artwork fills 78% of the square (safe inside Android's circle). */
function draw(img: HTMLImageElement, look: Look, bg: string, zoom: number, size: number) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const x = c.getContext("2d")!;
  x.fillStyle = bg;
  x.fillRect(0, 0, size, size);
  const [bx0, by0, bx1, by1] = look.box;
  const bw = bx1 - bx0, bh = by1 - by0;
  const s = (size * 0.78 * zoom) / Math.max(bw, bh);
  const cx = (bx0 + bx1) / 2, cy = (by0 + by1) / 2;
  x.imageSmoothingQuality = "high";
  x.drawImage(img, size / 2 - cx * s, size / 2 - cy * s, img.naturalWidth * s, img.naturalHeight * s);
  return c;
}

export function IconMaker({ logo, label, initialZoom, initialBg, initialMade, onChange }: {
  logo: string; label: string; initialZoom?: number; initialBg?: string; initialMade?: boolean;
  onChange?: (made: boolean) => void;
}) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [look, setLook] = useState<Look | null>(null);
  const [zoom, setZoom] = useState(initialZoom ?? 1);
  const [bg, setBg] = useState<string | null>(initialBg ?? null);
  const [use, setUse] = useState(!!initialMade);

  useEffect(() => {
    const i = new Image();
    i.onload = () => { const l = analyse(i); setImg(i); setLook(l); setBg((b) => b ?? l.bg); };
    i.src = logo;
  }, [logo]);

  const color = bg ?? look?.bg ?? "#ffffff";
  const preview = useMemo(() => (img && look ? draw(img, look, color, zoom, 180).toDataURL("image/png") : ""), [img, look, color, zoom]);
  const png = useMemo(() => {
    if (!img || !look || !use) return "";
    const c = draw(img, look, color, zoom, 512);
    const p = c.toDataURL("image/png");
    return p.length < 700_000 ? p : c.toDataURL("image/jpeg", 0.92); // photo-like logos make big PNGs
  }, [img, look, color, zoom, use]);

  const short = label.length > 12;
  const shown = useMemo(() => (short ? label.slice(0, 11) + "…" : label), [label, short]);

  if (!look) return <p className="text-sm text-muted">Reading your logo…</p>;
  return (
    <div className="space-y-3" data-testid="icon-maker">
      <label className="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" checked={use} data-testid="icon-make" onChange={(e) => { setUse(e.target.checked); onChange?.(e.target.checked); }} />
        Make my app icon from my logo
      </label>
      <div className="flex flex-wrap items-end gap-5 rounded-xl p-4" style={{ background: "linear-gradient(135deg,#3b4a6b,#6b4f7a 60%,#a0647a)" }} data-testid="home-screen-preview">
        {[{ k: "iPhone", r: "22%" }, { k: "Android", r: "50%" }].map((p) => (
          <div key={p.k} className="flex flex-col items-center gap-1 w-[76px]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={preview} alt={`${p.k} icon`} width={60} height={60} className="h-[60px] w-[60px] shadow-md" style={{ borderRadius: p.r }} />
            <span className="max-w-full truncate text-[12px] leading-tight text-white drop-shadow">{shown}</span>
            <span className="text-[11px] text-white/70">{p.k}</span>
          </div>
        ))}
        <div className="flex flex-col items-center gap-1">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={preview} alt="Big icon" width={96} height={96} className="h-24 w-24 rounded-[22%] shadow-md" />
          <span className="text-[11px] text-white/70">Up close</span>
        </div>
      </div>
      {short && <p className="text-sm text-muted" data-testid="short-name-tip">Phones cut names longer than about 12 letters, so it shows as &ldquo;{shown}&rdquo;. A shorter name above fits.</p>}
      <div className="grid sm:grid-cols-2 gap-4">
        <label className="block text-sm">
          <span className="font-medium">Logo size</span>
          <input type="range" min={0.8} max={2.2} step={0.05} value={zoom} data-testid="icon-zoom" onChange={(e) => setZoom(Number(e.target.value))} className="mt-2 block w-full" />
          <span className="text-muted">{zoom <= 1.02 ? "Whole logo" : zoom < 1.5 ? "Bigger" : "Zoomed in on the middle"}</span>
        </label>
        <label className="block text-sm">
          <span className="font-medium">Background</span>
          <span className="mt-2 flex items-center gap-2">
            <input type="color" value={color} onChange={(e) => setBg(e.target.value)} className="h-9 w-12 rounded border border-line bg-transparent" aria-label="Icon background color" />
            {color.toLowerCase() !== look.bg && <button type="button" className="text-sm underline" onClick={() => setBg(look.bg)}>Match my logo</button>}
          </span>
        </label>
      </div>
      {use && <>
        <input type="hidden" name="icon_made" value={png} />
        <input type="hidden" name="icon_bg" value={color} />
        <input type="hidden" name="icon_zoom" value={String(zoom)} />
      </>}
    </div>
  );
}
