import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Verdant — Programming Farm",
  description: "Learn to think like a programmer by building and automating a living farm.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
