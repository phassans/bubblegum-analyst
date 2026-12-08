import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { TourProvider } from "@/components/tour";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "BubbleGum Analyst",
  description: "Ask your rent rolls and T12s anything, and get reports and alerts on a schedule.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="h-full bg-muted/30">
        <TooltipProvider>
          <TourProvider>{children}</TourProvider>
        </TooltipProvider>
        <Toaster position="top-center" />
      </body>
    </html>
  );
}
