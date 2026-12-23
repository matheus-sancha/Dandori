import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@fontsource/selawik/400.css";
import "@fontsource/selawik/600.css";
import "@/ui/theme.css";

export const metadata: Metadata = {
  title: { default: "Dandori", template: "%s · Dandori" },
  description: "Project management for people and AI agents.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
