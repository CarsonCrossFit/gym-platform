import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { PLATFORM_NAME } from "@/lib/brand";
import { PhoneHelpers } from "@/components/phone-helpers";
import { TapFeedback } from "@/components/tap-feedback";
import { AppUpdater } from "@/components/app-updater";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = {
  title: { default: PLATFORM_NAME, template: `%s · ${PLATFORM_NAME}` },
  description: "All-in-one gym management",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "My Gym" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // the on-screen keyboard shrinks the page, so the field and its Save button stay above it
  interactiveWidget: "resizes-content",
  themeColor: "#ffffff",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`h-full ${inter.variable}`}>
      <body className="min-h-full">{children}<PhoneHelpers /><TapFeedback /><AppUpdater /></body>
    </html>
  );
}
