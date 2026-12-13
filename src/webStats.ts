// Mesure d'audience de la version web publiée (#242) : une visite par ouverture de l'app, envoyée à GoatCounter comme
// pour les pages du site. Pas de script de GoatCounter (la politique de sécurité du .htaccess n'accepte que les scripts
// du site, `script-src 'self'`) : une simple image vers l'adresse `/count`, que `img-src` laisse passer. Aucun cookie,
// aucune donnée du projet. Seulement dans la version web publiée (`webBuild` et `PROD`, main.tsx), jamais dans l'app.

/** Compte GoatCounter du site mondowrite.app. */
export const GOATCOUNTER = "https://sebastienpiconnier.goatcounter.com/count";

/** Chemin compté : toujours celui de l'app, quels que soient les paramètres d'ouverture (fichiers lancés, etc.). */
export const WEB_STATS_PATH = "/app/";

export interface VisitContext {
  hostname: string;
  referrer: string;
  screenWidth: number;
  online: boolean;
}

/** Adresse de comptage, ou null quand la visite ne doit pas compter (machine locale, hors ligne). Pure. */
export function countUrl(ctx: VisitContext, rnd: string): string | null {
  if (!ctx.online) return null;
  // Comme le script de GoatCounter : rien depuis la machine locale (`npm run preview:web`).
  if (/^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)$/.test(ctx.hostname) || ctx.hostname.endsWith(".localhost")) return null;
  const params = new URLSearchParams({ p: WEB_STATS_PATH, t: "MondoWrite (web)" });
  // Provenance : seulement un autre site (un retour depuis mondowrite.app n'apprend rien).
  try {
    if (ctx.referrer && new URL(ctx.referrer).hostname !== ctx.hostname) params.set("r", ctx.referrer);
  } catch {
    // provenance illisible : ignorée
  }
  if (ctx.screenWidth > 0) params.set("s", String(Math.round(ctx.screenWidth)));
  params.set("rnd", rnd);
  return `${GOATCOUNTER}?${params.toString()}`;
}

/** Signale l'ouverture de l'app. N'échoue jamais : une mesure perdue n'a aucune conséquence. */
export function countVisit(): void {
  try {
    const url = countUrl(
      {
        hostname: location.hostname,
        referrer: document.referrer,
        screenWidth: window.screen?.width ?? 0,
        online: navigator.onLine,
      },
      Math.random().toString(36).slice(2, 10),
    );
    if (!url) return;
    const img = new Image();
    img.src = url;
  } catch {
    // rien : la mesure est facultative
  }
}
