import type { Metadata, Viewport } from "next";
import { Manrope } from "next/font/google";
import SiteNav from "@/components/SiteNav";
import "./globals.css";

const manrope = Manrope({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-manrope",
});

export const metadata: Metadata = {
  title: "QueueIQ: what happens to power projects waiting to join the US grid",
  description:
    "Real outcomes of past projects in the PJM, MISO, CAISO and SPP interconnection queues, and a " +
    "survival model that ranks a new project against recent entrants.",
};

export const viewport: Viewport = {
  themeColor: "#070C18",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={manrope.variable}>
      <body>
        <SiteNav />
        {children}
      </body>
    </html>
  );
}
