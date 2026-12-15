import NextLink from "next/link";
import type { ComponentProps } from "react";

/**
 * The app's link: like Next's, but it doesn't load the page ahead just because the link is on screen.
 * (A screen with 25 menu links would load 25 pages every time it refreshed.) Pages still load ahead when a
 * pointer rests on a link or a finger touches it (see TapFeedback), which is when it pays off.
 */
export default function Link({ prefetch = false, ...props }: ComponentProps<typeof NextLink>) {
  return <NextLink prefetch={prefetch} {...props} />;
}
