# Version web : services en ligne et appareils (#227)

> **Statut : code prêt (décembre 2026) ; Chrome et Safari relevés le 11 décembre 2026 (mêmes résultats). Firefox non essayé : le résultat dépend des en-têtes envoyés par chaque service, les mêmes pour tous les navigateurs.**

Dans l'app installée, les appels réseau passent par le client de Tauri (`@tauri-apps/plugin-http`), qui ignore les règles des navigateurs. Dans la version web, chaque service doit accepter les appels d'une page d'un autre site (CORS). Chaque module choisit déjà le `fetch` du navigateur hors de Tauri : rien ne casse à la construction, mais un service qui refuse les pages web échoue à l'usage.

## Services

| Module | Service | Dans le navigateur | Remarque |
|---|---|---|---|
| `ai/providers.ts` | Claude (Anthropic) | Chrome et Safari : oui | en-tête `anthropic-dangerous-direct-browser-access` déjà envoyé |
| `ai/providers.ts` | OpenAI, OpenRouter | Chrome et Safari : oui | |
| `ai/providers.ts` | Ollama, LM Studio | réglage du serveur | `OLLAMA_ORIGINS` = adresse de la page ; LM Studio : « Enable CORS ». Phrase dans les Réglages (`t.ai.webOrigin`). Chrome peut aussi demander l'accès au réseau local |
| `ai/chatgpt.ts`, `ai/apple.ts` | Abonnement ChatGPT, Apple Intelligence | absents | demandent l'app (`offersChatGPT`, `appleStatus`) |
| `languagetool/api.ts` | LanguageTool gratuit et Premium | Chrome et Safari : oui | serveur personnel : `--allow-origin` (phrase dans les Réglages, `t.languageTool.webOrigin`) |
| `imageSources.ts` | Openverse, Pixabay, Unsplash | Chrome et Safari : oui (Pixabay avec une vraie clé ; sa réponse d'erreur à une clé fausse n'a pas l'en-tête CORS, le message d'erreur de l'app s'affiche alors) | téléchargement : si l'hôte de la grande image refuse, la vignette suit (`downloads`) |
| `thesaurus.ts`, `upscaler.ts`, `examples.ts` | mondowrite.app | Chrome et Safari : oui (même site) | publiée sous `/app/`, aucun en-tête à poser |
| `web.ts` | Lecture d'une page (carte Lien) | absente | `canReadPages` (#226) |
| `export/*` | PDF, Word, EPUB, HTML jouable, couverture KDP | à relever | « Enregistrer sous » du navigateur (Chrome, Edge), téléchargement ailleurs |

### Relever les résultats

Sur https://mondowrite.app/app/, outils de développement, onglet Console, coller :

```js
(async () => {
  const tests = [
    ["Claude", "https://api.anthropic.com/v1/models", { headers: { "x-api-key": "test", "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" } }],
    ["OpenAI", "https://api.openai.com/v1/models", { headers: { authorization: "Bearer test" } }],
    ["OpenRouter", "https://openrouter.ai/api/v1/models"],
    ["LanguageTool gratuit", "https://api.languagetool.org/v2/languages"],
    ["LanguageTool Premium", "https://api.languagetoolplus.com/v2/languages"],
    ["Openverse", "https://api.openverse.org/v1/images/?q=phare&page_size=1"],
    ["Pixabay", "https://pixabay.com/api/?key=test&q=phare"],
    ["Unsplash", "https://api.unsplash.com/search/photos?query=phare", { headers: { authorization: "Client-ID test" } }],
    ["Synonymes (mondowrite.app)", "/thesaurus/thesaurus.json"],
    ["Exemples (mondowrite.app)", "/exemples/exemples.json"],
  ];
  for (const [name, url, options] of tests) {
    try {
      const response = await fetch(url, options);
      console.log(`OK      ${name} (réponse ${response.status})`);
    } catch {
      console.log(`BLOQUÉ  ${name}`);
    }
  }
})();
```

« OK » avec une réponse 401 ou 403 est un bon résultat : le service a répondu à la page (la clé de test est fausse). « BLOQUÉ » : le navigateur a refusé la réponse (CORS) ou le service est injoignable. À faire dans Chrome, Safari et Firefox, et à reporter dans le tableau.

## Google Drive sur ChromeOS

À essayer sur un Chromebook, dans Chrome : « Ouvrir un dossier », choisir un dossier de « Mon Drive » dans l'app Fichiers, écrire quelques cartes, recharger, puis ouvrir le même dossier depuis un autre appareil.

| Essai | Résultat |
|---|---|
| Le sélecteur propose « Mon Drive » | à relever |
| Écriture et relecture des cartes | à relever |
| Changements faits sur un autre appareil vus par l'app (relecture des dates, `watch`) | à relever |

Selon le résultat : collaboration possible par un dossier Drive partagé, ou réservée aux versions installées. La synchronisation directe avec Google Drive n'est pas dans ce lot.

## Politique de sécurité

`connect-src` n'est pas limité dans le `.htaccess` (#225) : les serveurs locaux (Ollama, LM Studio, LanguageTool personnel) ont une adresse choisie par l'auteur, sur n'importe quel port. La politique limite déjà les scripts au site lui-même (`script-src 'self'`), ce qui protège contre l'essentiel.
