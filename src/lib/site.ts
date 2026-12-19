// Endereço público do site (o workflow do GitHub Pages preenche sozinho;
// com domínio próprio vira https://seu-dominio).
export const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://bykoro.github.io/notabr").replace(
  /\/$/,
  "",
);

export const siteName = "NotaBR";

/** Caminho do estado na URL: /estado/sp/ */
export const statePath = (uf: string) => `/estado/${uf.toLowerCase()}/`;
