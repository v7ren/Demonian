import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Demonian — website copier",
  description: "Copy Weebly and HTML sites into Next.js or WordPress, in the browser.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
