// Tests (Vitest, `setupFiles`) : toutes les langues sont inscrites d'un coup, sans attendre de chargement,
// pour que `getT()` et `setLang` restent immédiats. Dans l'app, chaque langue est lue à la demande (langs.ts).
import { fr } from "./fr";
import { en } from "./en";
import { es } from "./es";
import { ca } from "./ca";
// i18n:tests (ligne repère pour scripts/i18n.mjs, ne pas retirer)
import { registerLang } from "./langs";

const ALL = {
  fr,
  en,
  // i18n:all (ligne repère pour scripts/i18n.mjs, ne pas retirer)
  es,
  ca,
};
for (const [code, file] of Object.entries(ALL)) registerLang(code as keyof typeof ALL, file);
