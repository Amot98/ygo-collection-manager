# ygo — Interface

Comment l'interface est pensée et ce qu'elle doit garder. Les règles d'écriture du code
(Tailwind, composants, tests) sont dans `app/CLAUDE.md` ; les valeurs exactes dans
`app/src/theme/tokens.json` et `app/src/theme/index.css`.

## 1. Principes

1. **Un outil de travail, pas une vitrine.** Le cas d'usage principal est la saisie en série
   (ajouter des dizaines de cartes à la suite) et la recherche dans une grande collection : la
   densité, le clavier et la rapidité priment sur l'effet.
2. **Toutes les valeurs viennent des tokens.** Couleurs, typographie, espacements, rayons, ombres.
   Aucune couleur ni taille en dur dans un composant (un script le vérifie) ; une dimension de mise
   en page qui revient devient un token nommé.
3. **Plusieurs thèmes, deux modes.** « Magicien Sombre » et « Dragon Blanc aux Yeux Bleus », chacun
   en sombre (défaut) et clair. Ajouter un thème = ajouter une palette ; changer de thème ou de mode
   ne change que les couleurs.
4. **Bilingue.** Interface FR (référence) et EN, langue des cartes réglée à part. Aucun libellé en
   dur ; prévoir +30 % de longueur en français, donc pas de largeur fixe sur un libellé.
5. **Accessible (AA).** Contrastes vérifiés par un test, focus clavier visible partout,
   information jamais portée par la seule couleur, contrôles natifs, `aria-label` sur chaque bouton
   icône.
6. **Desktop.** De 1280 à 2560 px de large ; une fenêtre native, pas un site.
7. **Rien d'inventé.** Une donnée que le cœur ne fournit pas n'est pas affichée : l'élément se
   masque proprement.
8. **Hors périmètre** : comptes, partage social, cloud, achat/vente intégré (on renvoie vers
   Cardmarket), mobile, deck builder.

## 2. Couleurs

Chaque palette (`tokens.json` → `themes.<id>.<mode>`) définit les mêmes rôles :

| Rôle | Usage |
|---|---|
| `background` / `paper` | fond de la fenêtre / des panneaux |
| `surface`, `surface-elevated`, `surface-hover`, `surface-sunken` | profondeur (menus, survol, zones en creux) |
| `field` | fond des champs |
| `border` / `border-active` | bordures, et bordure du champ actif |
| `fg`, `fg-secondary`, `fg-disabled` | texte ; `fg-disabled` est réservé aux contrôles désactivés |
| `primary`, `secondary`, `accent` (or) | marque, actions, valeur ; chacun avec une variante `*-text` |
| `success`, `warning`, `error`, `info` | statuts |
| `backdrop`, `shadow-color` | voile des dialogues, couleur des ombres |

Plus les couleurs métier : états (MT → PO), paliers de rareté (neutre, argent, bleu, or, foil en
dégradé), cadres de carte, attributs.

- **Une couleur de fond n'est jamais une couleur de texte.** Le texte coloré utilise `*-text`. En
  clair, l'or n'est jamais du texte.
- **Teintes** : `couleur/alpha`, avec des repères fixes — 8 % (fond d'alerte), 12 % (fond de puce,
  ligne sélectionnée), 15 % (actif), 18 % (bouton bascule actif), 35–45 % (bordures teintées).
- **Contrastes** : tout couple texte/fond utilisé atteint 4,5:1 dans les quatre combinaisons ;
  `app/src/theme/contrast.test.ts` le vérifie, et tout nouveau thème doit le passer.

## 3. Typographie, forme, élévation

| Style | Police | Taille / interligne | Graisse | Usage |
|---|---|---|---|---|
| `h1` | Space Grotesk | 28 / 36 | 600 | titre de page |
| `h2` | Space Grotesk | 20 / 28 | 600 | dialogue, section |
| `h3` | Space Grotesk | 18 / 24 | 600 | nom de carte dans la Database |
| `stat` / `stat-sm` | Space Grotesk | 34 / 40, 24 / 30 | 700 | valeur estimée (or), autres stats |
| `body` | Inter | 14 / 20 | 400 | texte courant |
| `body-strong` | Inter | 13.5 / 20 | 600 | nom dans une cellule |
| `caption` | Inter | 12 / 16 | 400 | métadonnées |
| `overline` | Inter | 11 / 16 | 600 | MAJUSCULES, espacement 0.08em |
| `code` | JetBrains Mono | 12.5 / 16 | 600 | `LOB-001`, compteurs techniques |

Polices embarquées (l'application fonctionne hors ligne). Chiffres tabulaires pour tous les prix,
quantités et compteurs ; montants formatés par `Intl.NumberFormat` dans la langue de l'interface.

- **Espacement** : grille de 4/8 px (4, 8, 12, 16, 24, 32, 48).
- **Rayons** : 2 (puces métier), 4 (champs), 8 (cartes, boutons), 12 (dialogues), pilule (filtres).
- **Élévation** : en sombre, la profondeur vient de la surface plus que de l'ombre. 0 = en creux ;
  1 = `paper` + bordure ; 2 = `surface-elevated` + ombre courte (menus, toasts, infobulles) ;
  3 = `surface-elevated` + ombre longue (dialogues, panneau latéral).
- **Focus** : contour de 2 px de la couleur de focus, décalé de 2 px, sur `:focus-visible`,
  partout.
- **Curseur** : la main sur tout ce qui agit au clic, « interdit » sur ce qui est désactivé.

## 4. Mise en page

```
┌──────────────┬──────────────────────────────────────────────────────────────┐
│ Barre        │ [ Recherche · Ctrl K ]            [↶ ↷ ⏱]   [+ Ajouter une carte] │
│ latérale     ├──────────────────────────────────────────────────────────────┤
│ (304 px,     │ Valeur estimée (dominante, or) │ Cartes │ Résultats          │
│ redimen-     │ Bannières (mise à jour, intégrité)                           │
│ sionnable)   │ N résultats · filtres actifs ×      Tri ▾   [Tableau|Galerie] │
│ logo         │ Tableau / liste / galerie                                    │
│ espaces      │ Pagination                                                   │
│ filtres      │                                                              │
│ Paramètres   │                                                              │
│ Aide         │                                                              │
└──────────────┴──────────────────────────────────────────────────────────────┘
```

- **Barre latérale** : logo ; bascule **Ma collection / Database** avec compteurs ; « Filtres et
  tri » + compteur ; filtres enregistrés ; groupes de filtres repliables (zone défilante) ;
  « Réinitialiser » (désactivé sans filtre) ; Paramètres, Aide, dossier des données et version.
  Pendant un import, une pastille de progression mène à Paramètres › Données. Sa largeur se règle
  en tirant son bord (souris ou clavier), double-clic pour revenir au défaut ; elle est mémorisée.
- **Barre du haut** : recherche (bouton d'effacement, spinner pendant la requête, **Ctrl+K** pour
  y aller) ; Annuler / Rétablir / Historique (désactivés sans historique, l'infobulle dit
  pourquoi) ; action principale « Ajouter une carte ».
- **Bandeau de stats** : la valeur estimée domine (or, sous-titre « Prix tendance Cardmarket · mis
  à jour le … ») ; présent dans les deux espaces.
- **Paramètres** est une page à onglets (Préférences, Collection, Données, Nouveautés) ; formulaire,
  historique, aide et confirmations sont des panneaux ou des dialogues, pas des pages.

## 5. Composants métier

Un concept = un composant, réutilisé partout (tableau, galerie, formulaire, filtres, Database),
dans `app/src/components/domain/`, montrés dans toutes leurs variantes sur `/__gallery`.

| Composant | Rendu |
|---|---|
| `RarityBadge` | code (`UR`) avec le nom en infobulle, couleur du palier |
| `ConditionChip` | pastille de couleur + code (`NM`), nom complet en infobulle |
| `LanguageTag` | drapeau + code (`FR`) |
| `FirstEditionBadge` | « 1re » / « 1st », absent si édition illimitée |
| `FrameChip`, `AttributeIcon`, `LevelIndicator`, `BanlistIndicator` | identité d'une carte : cadre, attribut, niveau/rang/lien, limitation |
| `OwnershipBadge` | « Possédée ×3 » (succès, coche) ou « Manquante » (bordure pointillée) |
| `Price`, `PriceTrend`, `Sparkline` | montant tabulaire ; tendance ▲/▼ en % ; mini-courbe des instantanés (`role="img"`) |
| `CardThumb` | illustration locale, cadre coloré en attendant ; agrandie au survol là où elle est petite |
| `StatCard`, `ActiveFilterChip`, `FilterGroup`, `RangeField`, `EmptyState` | briques d'écran |
| `ImportTaskCard` | statut, barre, %, début, durée, action, étapes avec compteurs |

Ordre constant des métadonnées d'un exemplaire : **rareté · langue · état · 1re éd.**

## 6. Écrans

- **Ma collection — tableau** : sélection, carte (vignette, nom → recherche, archétype → filtre),
  set (→ filtre), rareté · langue · état · 1re éd., quantité, prix (total si quantité > 1, marché
  en or), commentaire tronqué, date relative, lien Cardmarket. Colonnes redimensionnables
  (mémorisées), la colonne Carte prend le reste. En-têtes triables avec sens et rang ; le menu de
  tri compose un tri multiple (y compris langue, état, 1re édition). Clic sur une ligne : édition.
- **Ma collection — galerie** : illustration, quantité et sélection en surimpression, nom, set,
  prix, puces métier. Mêmes sélection, tri et filtres.
- **Sélection** : la barre d'outils devient une barre contextuelle (« n exemplaires · valeur ») avec
  « Modifier en masse » (seuls les champs renseignés changent) et « Supprimer » (la baisse de
  valeur est annoncée, l'action est annulable).
- **Database** : une carte par ligne — illustration (agrandie au survol), nom, archétype,
  métadonnées, ATK/DEF, texte sur deux lignes avec « Lire la suite », et avec un set choisi le
  numéro (`N° : LOB-001`) et les raretés en toutes lettres. À droite : possession, prix (tendance
  ou « dès X € »), Ajouter + Cardmarket, « Voir les exemplaires », « Prix par impression »
  (dépliable : une ligne par impression avec moyennes, sparkline, « ≈ rapproché par nom »). Les
  filtres de monstre n'apparaissent qu'avec un cadre de monstre coché ; possession et rareté
  qu'avec un set.
- **Formulaire** (panneau à droite) : nom (choix obligatoire dans la liste) ; langue | set ;
  rareté (limitée au set) ; état (7 boutons) ; archétype ; quantité | prix | 1re édition ; prix du
  marché + « Utiliser ce prix » ; prix rapides ; commentaire. Pied : « Enregistrer les paramètres
  pour les cartes suivantes » (preset), Annuler, Ajouter, **Ajouter et continuer**, aide clavier.
- **Historique** : du plus récent au plus ancien, type (icône et couleur), nombre de cartes,
  détail (nom, fichier, champs modifiés), date relative ; « Annuler ce changement » (lui seul) et
  « Revenir ici » (lui et tous les plus récents).
- **Paramètres** : Préférences (langues, mode, thème, mises à jour) ; Collection (import CSV
  annulable, export, dossier des données) ; Données (contenu du catalogue, import du catalogue par
  portée, import des prix Cardmarket en trois fichiers avec liens de téléchargement, tâches
  récentes) ; Nouveautés (les notes de la version installée et des précédentes, la plus récente
  en tête, marquée « Installée »).
- **Accueil** : au premier lancement et depuis l'Aide — ce qu'est ygo, où sont les données, et
  « Importer le catalogue ».

## 7. États

| État | Règle |
|---|---|
| Premier lancement | guide vers l'import du catalogue (étapes 1-2-3) ; recherche et ajout désactivés |
| Collection vide | « Parcourir la Database », « Importer un CSV », astuce de saisie en série |
| Chargement | squelettes **à la forme** de la mise en page finale ; jamais sans fin : erreur après le délai |
| Aucun résultat | en-tête conservé ; message citant la recherche et les filtres ; « Retirer les filtres », « Effacer la recherche », « Chercher dans la Database » |
| Cœur injoignable | message rassurant sur les données, **Réessayer**, détail technique discret |
| Toasts | en bas à gauche, 6 s, icône et couleur du statut, une action (Annuler, Rétablir, Réessayer…) ; `role="status"`, `alert` pour les erreurs |
| Envoi en cours | bouton en chargement, largeur stable, double envoi impossible |
| Erreur d'enregistrement | **le formulaire garde tout** ; alerte en tête avec Réessayer |
| Imports | en cours / terminé / échec (Réessayer, étapes suivantes « Non exécuté ») / interrompu (Relancer) |

Chaque état a un scénario du cœur simulé (`?scenario=`), testé et capturé.

## 8. Comportements

- **Recherche** : publiée après une pause (800 ms sous trois caractères, 300 ms au-delà) ou sur
  Entrée ; porte sur l'espace courant.
- **Filtres** : appliqués dès qu'ils changent ; compteur des filtres actifs ; tout l'état de
  l'écran (filtres, texte, tri, page, vue) est dans les paramètres de la route, donc dans les
  filtres enregistrés.
- **Clavier** : Ctrl+K recherche ; Ctrl+Z annule, Ctrl+Y / Ctrl+Maj+Z rétablit (sauf dans un champ
  texte) ; dans le formulaire, Entrée ajoute, Ctrl+Entrée ajoute et continue, Échap ferme et rend
  le focus. Tout le parcours de saisie en série se fait sans souris.
- **Valeur estimée** : calculée par le cœur, jamais recalculée par l'interface.
- **Langue des cartes** : change les noms affichés sans changer l'interface.
- **Liens** : nom → recherche ; set → filtre ; archétype → filtre ; Cardmarket → navigateur.
