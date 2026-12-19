import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

// Endereço público do site (o workflow do GitHub Pages preenche sozinho;
// com domínio próprio vira https://seu-dominio).
const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://bykoro.github.io/notabr").replace(/\/$/, "");

const title = "NotaBR — qual nota o seu estado merece?";
const description = "Moradores e visitantes dão nota de 1 a 10 para os 27 estados do Brasil.";
const image = {
  url: `${siteUrl}/og.png`,
  width: 1200,
  height: 630,
  alt: "Mapa do Brasil colorido pela nota de cada estado",
};

export const metadata: Metadata = {
  metadataBase: new URL(`${siteUrl}/`),
  title,
  description,
  alternates: { canonical: `${siteUrl}/` },
  openGraph: {
    type: "website",
    locale: "pt_BR",
    siteName: "NotaBR",
    url: `${siteUrl}/`,
    title,
    description,
    images: [image],
  },
  twitter: {
    card: "summary_large_image",
    title,
    description,
    images: [image],
  },
};

export const viewport: Viewport = {
  themeColor: "#09090b",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR" className={`dark ${geistSans.variable} ${geistMono.variable}`}>
      <body className="antialiased">
        <TooltipProvider>{children}</TooltipProvider>
        <Toaster theme="dark" position="top-center" />
      </body>
    </html>
  );
}
