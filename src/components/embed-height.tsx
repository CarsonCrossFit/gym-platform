"use client";
import { useEffect } from "react";

/** Inside an iframe on the gym's website: keep the frame as tall as the page. */
export function EmbedHeight() {
  useEffect(() => {
    const el = () => document.querySelector<HTMLElement>("[data-embed-root]");
    // measure the content, not the page: the page is as tall as the frame, so measuring it would grow the frame forever
    const post = () => window.parent?.postMessage({ type: "gymos-intro-height", height: Math.ceil(el()?.getBoundingClientRect().height ?? document.documentElement.scrollHeight) }, "*");
    post();
    const ro = new ResizeObserver(post);
    ro.observe(el() ?? document.body);
    return () => ro.disconnect();
  }, []);
  return null;
}
