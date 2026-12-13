import type { Metadata } from "next";
import Script from "next/script";
import { Hanken_Grotesk } from "next/font/google";
import "./globals.css";
import "@/styles/design/base.css";
import "@/styles/design/components.css";
import "@/styles/design/theme.css";
import "@/styles/design/app.css";

// Free match for Standards' Söhne.
const grotesk = Hanken_Grotesk({ subsets: ["latin"], variable: "--font-a", weight: ["400", "500", "600"] });

export const metadata: Metadata = {
  title: "Second Read",
  description: "Every SNAP budget, rechecked by the rules before it's approved.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={grotesk.variable} suppressHydrationWarning>
      <body>
        <Script src="/design/runtime.js" strategy="beforeInteractive" />
        {children}
      </body>
    </html>
  );
}
