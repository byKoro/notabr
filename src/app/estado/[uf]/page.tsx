import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StatePage } from "@/components/state-page";
import { siteName, siteUrl, statePath } from "@/lib/site";
import { STATES, UFS, isUF, type UF } from "@/lib/states";

type Props = { params: Promise<{ uf: string }> };

// Export estático: só existem as 27 páginas geradas no build.
export const dynamicParams = false;

export function generateStaticParams() {
  return UFS.map((uf) => ({ uf: uf.toLowerCase() }));
}

function parseUF(raw: string): UF | null {
  const uf = raw.toUpperCase();
  return isUF(uf) ? uf : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const uf = parseUF((await params).uf);
  if (!uf) return {};
  const name = STATES[uf];
  const url = `${siteUrl}${statePath(uf)}`;
  const title = `${name} (${uf}): nota e avaliações | ${siteName}`;
  const description = `Qual nota ${name} merece? Veja a média de 1 a 10, o que moradores e visitantes dizem e dê a sua nota.`;
  const image = {
    url: `${url}og.png`,
    width: 1200,
    height: 630,
    alt: `${name} (${uf}) no NotaBR`,
  };
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      type: "website",
      locale: "pt_BR",
      siteName,
      url,
      title,
      description,
      images: [image],
    },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

export default async function Page({ params }: Props) {
  const uf = parseUF((await params).uf);
  if (!uf) notFound();
  return <StatePage uf={uf} />;
}
