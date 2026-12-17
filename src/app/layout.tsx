import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "Image to 3D", description: "Turn any image into 3D models, 2D assets and texture maps." };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
