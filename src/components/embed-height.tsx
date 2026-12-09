"use client";
import { useEffect } from "react";

/** Inside an iframe on the gym's website: keep the frame as tall as the page. */
export function EmbedHeight() {
  useEffect(() => {
    const post = () => window.parent?.postMessage({ type: "gymos-intro-height", height: document.documentElement.scrollHeight }, "*");
    post();
    const ro = new ResizeObserver(post);
    ro.observe(document.body);
    return () => ro.disconnect();
  }, []);
  return null;
}
