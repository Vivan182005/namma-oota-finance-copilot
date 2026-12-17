import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Namma Oota Kitchens — Finance Copilot",
  description:
    "Zero-hallucination SQL finance assistant for Namma Oota Kitchens (Sep-Nov 2026). Ask via chat or voice note; get verified answers, PDF/Word briefs, and messy-data audits.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased selection:bg-emerald-100 selection:text-emerald-950">
        {children}
      </body>
    </html>
  );
}
