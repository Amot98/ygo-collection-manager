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
   en sombre (défaut) et clair, plus les thèmes que l'utilisateur crée ; tous se modifient et se
   suppriment (§8). Changer de thème ou de
   mode ne change que les couleurs.
4. **Bilingue.** Interface FR (référence) et EN, langue des cartes réglée à part. Aucun libellé en
   dur ; prévoir +30 % de longueur en français, donc pas de largeur fixe sur un libellé.
5. **Accessible (AA).** Contrastes vérifiés par un test, focus clavier visible partout,
   information jamais portée par la seule couleur, contrôles natifs, `aria-label` sur chaque bouton
   icône.
6. **Desktop.** De 1280 à 2560 px de large ; une fenêtre native, pas un site.
7. **Rien d'inventé.** Une donnée que le cœur ne fournit pas n'est pas affichée : l'élément se
   masque proprement.
8. **Hors périmètre** : comptes, partage social, cloud, achat/vente intégré (on renvoie vers
   Cardmarket), mobile.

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
  `app/src/theme/contrast.test.ts` le vérifie, et tout nouveau thème doit le passer. Les palettes
  dérivées des thèmes personnalisés sont tenues au même seuil (`derive.test.ts`, §8).
- **Constantes d'un thème à l'autre** : les couleurs de statut (succès, avertissement, erreur,
  info) et les couleurs métier (états, raretés, cadres, attributs, banlist).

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

- **Barre latérale** : logo ; bascule **Collection / Database / Decks** (trois colonnes, compteurs
  en mono) ; « Filtres et
  tri » + compteur ; filtres enregistrés ; groupes de filtres repliables (zone défilante) ;
  « Réinitialiser » (désactivé sans filtre) ; Liste de souhaits (pastille or « n sous votre seuil »),
  Paramètres, Aide, dossier des données et version.
  Pendant un import, une pastille de progression mène à Paramètres › Données. Sa largeur se règle
  en tirant son bord (souris ou clavier), double-clic pour revenir au défaut ; elle est mémorisée.
- **Barre du haut** : recherche (bouton d'effacement, spinner pendant la requête, **Ctrl+K** pour
  y aller ; champ actif et vide → panneau dessous : dans la collection et la Database,
  « Recherches récentes » de l'espace (les 8 dernières, la plus récente d'abord ; ↓ y entre, ↑ / ↓
  s'y déplacent, un clic ou Entrée relance une recherche, une croix l'oublie, « Tout effacer ») puis
  « Astuces de recherche », un exemple par règle de la syntaxe, la règle du nom exact en plus dans
  la Database ; il disparaît dès la frappe, à Échap ou quand le focus quitte la recherche, et les
  astuces décrivent le champ pour les lecteurs d'écran) ; dans la
  collection et la Database, à côté, **Assistant** (D26 : bouton contour, teinté tant qu'une demande est en cours,
  dont elle est l'infobulle) ; Annuler / Rétablir / Historique (désactivés sans historique, l'infobulle dit
  pourquoi) ; « N photos à valider » (dossier de numérisation, D22 : seulement quand des cartes
  attendent ou qu'une photo est en lecture, spinner alors) ; action principale « Ajouter une carte ».
- **Assistant de recherche** (dialogue, D26) : une demande en langage courant, français ou anglais,
  à part de la barre de recherche, qui cherche toujours un nom ; champ « Votre demande », exemples en
  pastilles (un clic cherche l'exemple), rappel des règles (codes en majuscules, mot entre guillemets
  = mot du nom), « Effacer la demande » quand une est en cours, Annuler, **Chercher** (Entrée). La
  demande en cours (`ask` dans les paramètres de la route, donc dans les filtres enregistrés)
  s'affiche au-dessus de la barre d'outils, dans un encadré à bordure primaire : « Assistant :
  « … » », Modifier (rouvre le dialogue), Effacer la demande ; puis « Compris » et une pastille par
  partie (« Attribut : Lumière », « Niveau : 8 », « Prix unitaire : ≥ 5,01 € »), avec « Chercher
  « mot » dans les noms seulement » (le mot passe entre guillemets) quand la partie est un mot, et
  « Retirer « … » de la demande » ; les mots laissés au nom (« Nom : hole »), les parties sans objet
  ici en pointillés (« … : ne s'applique pas ici ») suivies de « Chercher dans ma collection » (depuis
  la Database : langue, état, édition) ou « Chercher dans la Database » (depuis la collection :
  possession), qui ouvre l'autre espace sur la même demande ; ce qui n'est pas compris (« Non
  compris : … »),
  et « Les cartes dont le nom contient ces mots sont aussi montrées » quand c'est le cas. Les
  corrections sont des textes écrits par le cœur. Elle restreint ce que la recherche et les filtres
  trouvent, totaux, valeur, sets et statistiques compris ; l'état vide propose « Effacer la demande »,
  et dans la collection « Chercher dans la Database » emporte la recherche et la demande. Les
  exemples ne sont pas les mêmes dans les deux espaces : la Database propose aussi « prix < 1 € » et
  « manquantes LOB », un set nommé y affichant ses impressions comme le filtre de set.
- **Photos à valider** (dialogue) : une ligne par photo, la plus ancienne d'abord — carte reconnue
  (vignette, nom, « par son code imprimé / son nom / son passcode », impression ou « set à
  choisir », langue, 1re édition, autres cartes possibles, nom du fichier) avec Ajouter et Ignorer ;
  photo sans carte ou illisible avec Relire, Ajouter à la main, Ignorer ; photo en lecture avec un
  spinner. Pied : « Ignorer les photos sans carte ». Ajouter ouvre le formulaire rempli d'après la
  photo (bandeau « Reconnue sur la photo ») ; l'ajout retire la photo, et « Ajouter et continuer »
  passe à la photo suivante qui montre une carte.
- **Bandeau de stats** : la valeur estimée domine (or, sous-titre « Prix tendance Cardmarket · mis
  à jour le … ») ; présent dans les deux espaces. Des prix de plus de 7 jours ajoutent « Prix vieux
  de N jours · Mettre à jour les prix » (→ Paramètres › Données). À côté de la valeur, dès deux imports de prix,
  sa tendance (sparkline et variation depuis le plus ancien import gardé, celle de la recherche
  quand elle est filtrée) ouvre **Évolution de la valeur estimée** (D15) : valeur actuelle et écart,
  courbe — une série en or, un repère par import, la dernière valeur écrite, axe des montants qui ne
  part pas de zéro, réticule et infobulle au survol ou aux flèches (Début / Fin) —, puis le tableau
  de chaque import (date, valeur, variation, cartes cotées), qui porte toutes les valeurs.
- **Paramètres** est une page à onglets (Préférences, Collection, Sauvegarde, Données, Nouveautés) ; formulaire,
  historique, aide et confirmations sont des panneaux ou des dialogues, pas des pages.

## 5. Composants métier

Un concept = un composant, réutilisé partout (tableau, galerie, formulaire, filtres, Database),
dans `app/src/components/domain/`, montrés dans toutes leurs variantes sur `/__gallery`.

| Composant | Rendu |
|---|---|
| `RarityBadge` | code (`UR`) avec le nom en infobulle ; le badge imite la finition de la carte, une famille par finition du nom (neutre, argent, or, motif secret, carte entière), plus rempli à mesure que la rareté monte ; traitements dans `src/theme/rarity.css` |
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

- **Ma collection — tableau** : sélection, carte (vignette, nom ↗ → la Database, cherchée sur le nom exact, archétype → filtre),
  set (→ filtre), rareté · langue · état · 1re éd., quantité, prix (total si quantité > 1, marché
  en or), commentaire tronqué, date relative, lien Cardmarket. Colonnes redimensionnables
  (mémorisées), la colonne Carte prend le reste. En-têtes triables avec sens et rang ; le menu de
  tri compose un tri multiple (y compris langue, état, 1re édition). Clic sur une ligne : édition.
- **Ma collection — par set** (troisième affichage, après Tableau et Galerie ; D16) : une ligne par
  set dont on possède une carte, les plus avancés d'abord — code et nom (→ les exemplaires de ce
  set, en tableau), date de sortie ; « n / N cartes », pourcentage et barre (verte quand le set est
  complet) ; cartes manquantes, coût pour compléter, cartes sans prix à part, ou « Complet » ;
  « Voir les manquantes » ouvre la Database sur ce set, possession « manquantes ». Recherche et
  filtres décident des exemplaires qui comptent (une ligne le rappelle) ; pas de tri ni de
  pagination ; la barre de sélection n'y apparaît pas.
- **Ma collection — statistiques** (quatrième affichage ; D18) : cinq panneaux — Rareté, Langue,
  État, Set, Archétype — en deux colonnes qui se tassent chacune. Une ligne par part : libellé
  (code et nom pour langue, état, set), barre d'une seule teinte mise à l'échelle de la plus grande
  part du panneau, montant, part du total (« < 1 % » plutôt que 0 %). « Compter en » bascule entre
  exemplaires et valeur estimée ; sets et archétypes se trient alors sur la mesure choisie et
  montrent les 8 premiers, le reste sur une ligne plus pâle (« 8 autres ») jusqu'à « Tout
  afficher ». Un libellé filtre la collection sur cette part et reste dans les statistiques ;
  « Sans archétype » et « autres » ne filtrent pas. Les barres sont décoratives : chaque liste est
  nommée (« Rareté, en exemplaires ») et chaque ligne porte ses chiffres. Pas de tri, de pagination
  ni de sélection. Chaque panneau choisit son graphique (trois boutons-icônes pressables en
  en-tête, « Graphique : Rareté »), gardé dans les préférences : **Barres** (ci-dessus),
  **Histogramme** (colonnes d'une teinte, part au-dessus, montant et code dessous, nom complet en
  titre et pour les lecteurs d'écran), **Camembert** (anneau aux couleurs `domain.chart` dans
  l'ordre du panneau, jamais recyclées : au-delà de 8 parts, les 7 plus grandes gardent leur
  couleur et le reste devient une part grise « N autres » ; 2 px de surface entre deux parts ; total
  au centre ; légende à côté avec pastille, nom, montant et part — c'est elle qui porte les
  chiffres, l'anneau est décoratif ; survoler une part ou sa ligne estompe les autres).
  `domain.chart` : les 8 teintes de référence de la méthode dataviz, une marche par mode, vérifiées
  (séparation daltonisme ≥ 10, vision normale ≥ 20) sur le papier des deux modes ; en clair, 4
  teintes sont sous 3:1, d'où la légende chiffrée.
- **Galerie** (Ma collection et Database, une seule tuile : `GalleryTile`) :
  - **Illustration** recadrée 4:3, cadrée haut, à la place de la carte entière ; elle est découpée
    dans l'image de la carte déjà en cache (`theme/art.css` : zone d'illustration d'un cadre
    standard, ou partie au-dessus de l'effet Pendule), sans second téléchargement. Liseré de 3 px
    sous l'image à la couleur du cadre.
  - Sur l'image, pastilles vitrées : rareté en haut à droite (la plus haute de l'impression dans
    la Database, « +n » s'il y en a d'autres ; aucune sans set choisi), prix en or en bas à gauche
    (« dès X € » dans la Database sans set), quantité en bas à droite (collection seulement).
  - Dessous : nom sur deux lignes, type en petites capitales (« Magie · Normale »,
    « Démon · Lien · Syntoniseur »), puis le pied, ordre constant — collection : set (filtre), langue,
    état, 1re éd. ; Database : `LOB-001` ou « n impressions », banlist, possession.
  - Plus d'un exemplaire (ou possédée plusieurs fois) : une pile de 1 ou 2 cartes derrière la tuile.
  - **Survol ou focus** : la tuile se soulève (l'illustration ne zoome pas), une barre d'actions remplace prix
    et quantité — collection : − / + exemplaire (− désactivé au dernier), aperçu, modifier,
    Cardmarket ; Database : Ajouter, aperçu, Cardmarket.
  - **Sélection** (collection) : la case n'apparaît qu'au survol, puis sur toutes les tuiles dès
    qu'une est cochée ; tuile sélectionnée cerclée de primaire ; même barre de sélection que le
    tableau.
  - **Taille S / M / L** dans la barre d'outils (gardée dans la fenêtre, comme les largeurs de
    colonnes) : S a l'illustration carrée et un pied réduit (cadre, set, langue, état).
  - **États** : chargement (tuiles squelettes), image en cours ou absente du build web (aplat
    teinté du cadre), image introuvable (« Illustration non téléchargée »).
  - La rareté repose sur un fond opaque : lisible sur toute illustration.
  - **Aperçu de la carte entière** (clic ou Espace sur l'illustration, ou l'œil) : image complète
    (360 px, dialogue de 1040 px), rareté écrite en toutes lettres et set sur une ligne, langue,
    état et quantité (ou cadre et possession) sur la suivante, type, attribut, niveau, ATK / DEF,
    banlist et texte de la carte, prix, actions de la page (Modifier ou Ajouter, Voir les exemplaires, Cardmarket) ;
    ← / → passent à la carte précédente / suivante de la page, Échap ferme.
- **Sélection** : la barre d'outils devient une barre contextuelle (« n exemplaires · valeur ») avec
  « Modifier en masse » (seuls les champs renseignés changent) et « Supprimer » (la baisse de
  valeur est annoncée, l'action est annulable).
- **Database** : une carte par ligne — illustration (agrandie au survol), nom, archétype,
  métadonnées, ATK/DEF, texte sur deux lignes avec « Lire la suite », et avec un set choisi le
  numéro (`N° : LOB-001`) et les raretés en toutes lettres, puis un bouton « Corriger les impressions »
  (icône seule) : une boîte de dialogue liste les impressions (code, set, rareté, « ajoutée par
  vous », un bouton Retirer par ligne), « Retirées par vous » avec « Rétablir », et un formulaire
  « Ajouter une impression » — set (liste cherchable), numéro (`022` ou le code imprimé), rareté ;
  le set et la rareté restent choisis après un ajout ; refus dans le formulaire (impression déjà
  là, set inconnu, numéro invalide). À droite : possession, prix (tendance
  ou « dès X € »), Ajouter + Cardmarket, « Voir les exemplaires » (→ la collection, cherchée sur le nom de la carte), « Prix par impression »
  (dépliable : une ligne par impression avec sa rareté quand elle est connue, « ≈ rareté estimée d'après le prix » quand elle est déduite des prix, « rareté choisie par vous » et un menu crayon « Choisir la rareté » — raretés du set, puis « Autres raretés », « Rareté déduite par l'import » pour revenir ; les impressions de la carte suivent —, un lien vers la page du produit sur Cardmarket, une corbeille « Retirer des prix le produit » pour un produit qui n'est pas la carte (listé ensuite sous le tableau, « Produits retirés par vous », avec « Rétablir ») ; quand un même code de set couvre plusieurs extensions Cardmarket (LOB et ses réimpressions), le nom de l'extension remplace celui du set, moyennes, sparkline, « ≈ rapproché par nom »). Les
  filtres de monstre n'apparaissent qu'avec un cadre de monstre coché ; possession et rareté
  qu'avec un set.
- **Formulaire** (panneau à droite) : en ajout, « Depuis une photo » (boîte de dialogue native,
  photos JPEG, PNG, HEIC…), ou une photo glissée sur la fenêtre (la zone en pointillés se colore
  pendant le survol ; parmi plusieurs fichiers, la première photo ; un autre fichier : « … n'est
  pas une photo ») ; la carte reconnue remplit nom, set, langue, 1re édition (seulement si
  lue) et la rareté quand le set n'en a qu'une, et un bandeau dit comment elle a été reconnue
  (code imprimé, nom, passcode), s'il reste le set à choisir, et propose les autres cartes possibles
  (« Pas cette carte ? ») ; il disparaît si une autre carte est choisie à la main. Aucune carte :
  avertissement avec conseil de prise de vue ; photo illisible : erreur ; le formulaire reste tel
  quel. Puis nom (choix obligatoire dans la liste) ; langue | set (saisie
  libre, avec la liste déroulante des sets de la carte) ;
  rareté en toutes lettres, sans code (limitée au set ;
  « Inconnue » n'est pas proposée) ; état (7 boutons) ; archétype ; quantité | prix | 1re édition ; prix du
  marché + « Utiliser ce prix » ; prix rapides ; commentaire. Pied : « Enregistrer les paramètres
  pour les cartes suivantes » (preset), Annuler, Ajouter, **Ajouter et continuer**, aide clavier.
- **Historique** : du plus récent au plus ancien, type (icône et couleur), nombre de cartes,
  détail (noms des cartes — les trois premiers, puis « et N autres » —, ou le fichier d'un import ;
  puis les champs modifiés), date relative ; « Annuler ce changement » (lui seul) et
  « Revenir ici » (lui et tous les plus récents).
- **Paramètres** : Préférences (langues, mode, thème — une carte par thème et « Créer un thème »,
  §8 —, mises à jour, fichier de paramètres — « Exporter les paramètres » en JSON, « Importer des
  paramètres… » après une confirmation qui dit ce qui sera remplacé ; fichier refusé en alerte, rien
  n'est changé ; dossier de sauvegarde introuvable ici signalé, sauvegarde désactivée —) ; Collection (import CSV annulable, export, dossier de numérisation — sans
  dossier : « Utiliser le dossier Caméra de <téléphone> » si un téléphone est relié, « Choisir un
  dossier » ; avec : le dossier, ce qui est lu, « Changer de dossier », « Désactiver » —) ;
  Sauvegarde (dossier des données — conservé après désinstallation, « Ouvrir le dossier » —,
  sauvegarde automatique — dossier choisi, dernière sauvegarde,
  échec signalé en alerte, « Sauvegarder maintenant », « Changer de dossier… », « Désactiver »,
  « Restaurer les corrections… » (aussi sans dossier choisi) —) ; Données (import de la Database : état — à jour du, sets et cartes —, une carte par
  portée — toute la Database, un set avec ses suggestions, une carte par passcode à 8 chiffres
  reconnue ou non, banlist seule avec ses comptes —, « Forcer la mise à jour », ce qui va se
  passer, un bouton qui nomme ce qu'il lance et dit pourquoi il est désactivé ; import des prix Cardmarket — date des prix courants, « Télécharger et importer les prix » en un
  clic (D17 ; désactivé sans Database, qui dit pourquoi), le seuil des variations signalées (« Signaler
  les cartes de ma collection dont le prix bouge d'au moins n % », enregistré dès qu'il est entre 1 et
  1 000, D24) avec « Voir les variations », puis, repliée sous « Depuis des fichiers
  déjà téléchargés » (dépliée d'elle-même quand on dépose des fichiers), l'import de fichiers :
  trois cases avec liens de téléchargement — les trois choisis
  ensemble (« Choisir les fichiers… ») ou déposés sur la fenêtre sont rangés chacun dans sa case
  selon ce que le cœur y lit, un fichier qui n'est pas un export est nommé en alerte, et l'import
  démarre dès qu'un même geste apporte les trois ; une case se remplit aussi seule et dit alors si
  son fichier est d'un autre type —, tâches
  récentes) ; Nouveautés (les notes de la version installée et des précédentes, la plus récente
  en tête, marquée « Installée »).
- **Decks — accueil** (« Mes decks ») : tri (modifié récemment, nom, valeur), « Importer un deck »,
  « Nouveau deck » ; une carte par deck : deux illustrations en éventail, nom (→ édition), état
  (« Valide · modifié … » ou le problème principal en warning, « Main incomplet : 23/40 »),
  « n cartes » (le Main deck ; les trois zones en infobulle), menu ⋯ (Ouvrir, Renommer, Dupliquer, Exporter, Supprimer) et en
  pied Possession `n/N`, Valeur (or), Genesys (`n pts`, « n interdites », — sans liste). Dans
  l'espace Decks, la barre latérale liste les decks à la place des filtres (vignette, nom,
  « 40 cartes » (le Main deck), « Avancé » ou le problème, point or tant que des modifications ne sont pas
  enregistrées, icône de validité) ; la barre du haut cherche les cartes à ajouter, Annuler /
  Rétablir agissent sur le deck ouvert (Historique reste celui de la collection, où le menu d'une
  carte peut ajouter des exemplaires) et l'action principale devient « Nouveau deck ».
- **Decks — édition** : trois colonnes — barre latérale | deck | panneau Database (420 px par
  défaut, redimensionnable par son bord gauche, mémorisé). « Retour à mes decks » au-dessus de
  l'en-tête. En-tête : nom (renommé en place : Entrée garde, Échap renonce), « Deck valide » ou « n problèmes ▾ »
  (la liste en popover), « Modifications non enregistrées » / « Enregistré », Importer, Exporter,
  Dupliquer, ⋯ (Renommer, Supprimer), **Enregistrer** (Ctrl S, désactivé sans changement) ; format,
  date de la banlist, « Cartes / Liste » (une tuile par exemplaire, ou par zone une ligne par carte :
  quantité, nom — l'illustration en grand à son survol —, l'état de la vérification — banlist,
  points Genesys `p × n = total pts` ou « Interdite », « n manquantes » ou « possédée » — et, au
  survol ou au focus, + / − un exemplaire, Monter / Descendre — les exemplaires de la carte
  regroupés —, Retirer de la zone) et « Vérifier : Normal / Possession / Genesys ». Bandeau : composition (trois
  jauges, marque à 40 sur le Main, couleur selon l'état), possession, valeur (en or) remplacée par
  les points Genesys pendant cette vérification. Zones Main / Extra / Side : compteur `42 / 40–60`,
  répartition, « Trier » (type, niveau, nom), une tuile 74×108 par exemplaire, cadre pointillé
  « Glissez des cartes ici » quand elle est vide. Une tuile ouvre son menu au clic, au clic droit
  ou à Entrée (aperçu, Déplacer vers le Side / le Main — **S** —, Retirer un exemplaire — **Suppr**
  —, Illustrer le deck avec cette carte, Ajouter à ma collection… — le formulaire sur
  cette carte —, Voir dans la Database, Retirer les n exemplaires) ; les
  flèches passent d'une tuile à l'autre. La carte qui illustre le deck porte une pastille et devient
  la couverture de la liste et de l'éventail de « Mes decks » (sans choix : la première carte) ; elle
  est oubliée quand son dernier exemplaire quitte le deck. Jetons et cartes Compétence ne sont pas
  proposés par le panneau et sont refusés partout (ajout, dépôt, import).
  Le panneau : nombre de cartes trouvées, Tout / Monstres / Magies / Pièges / Extra, « Possédées
  uniquement » (activé d'office pendant la vérification Possession), une ligne par carte : son nom
  sur toute la largeur (deux lignes au plus), puis seulement ce qui compte pour un deck — compteur
  `n/max` (warning à la limite), banlist ou points Genesys, exemplaires possédés — et « + Main » (« + Extra » pour un monstre d'Extra) /
  « + Side », désactivés quand la carte ne peut plus entrer.
- **Decks — glisser-déposer** : depuis le panneau (copie) ou une tuile (déplacement, ordre). La
  carte suit le curseur (inclinée, anneau, « nom · n/max ») ; la zone visée prend une bordure
  pointillée et « + 1 nom », un trait de 3 px montre où elle entrera ; un monstre d'Extra lâché sur
  le Main va dans l'Extra (c'est l'Extra qui s'allume). Un dépôt refusé (4e exemplaire, Limitée,
  Interdite, zone pleine, carte du Main sur l'Extra) passe la zone en rouge, « Dépôt impossible »,
  et le toast dit pourquoi (« Mettre dans le Side » quand la zone est pleine). Au clavier :
  Espace saisit, flèches, Espace dépose, Échap annule, avec des annonces. Les boutons et le menu
  font tout ce que fait le glisser.
- **Decks — Possession** : exemplaires possédés attribués au Main, puis à l'Extra, puis au Side ;
  tuile possédée cochée, tuile manquante pâlie, en gris, contour pointillé et bandeau
  « Manquante » ; bandeau « Il vous manque n cartes (X €) », et sous son texte « Ajouter les
  manquantes à ma liste de souhaits », « Exporter en CSV », « Copier la liste des manquantes ».
- **Decks — Genesys** : points en pastille or sur les tuiles, Lien et Pendule pâlies avec
  « Interdite », banlist masquée ; bandeau jouable ou non, plafond (100, 50, 200 ou un autre,
  mémorisé dans les préférences), rappel des règles et date de la liste, jauge, les cinq cartes qui
  coûtent le plus, les interdites. Sans liste importée : « Points Genesys non importés » et un lien
  vers Paramètres › Données, portée « Points Genesys ».
- **Decks — Main de départ** : sous les zones, « En premier · 5 / En second · 6 » et jusqu'à
  quatre groupes nommés (« Groupe n » par défaut) de cartes du Main deck — une carte peut être dans
  plusieurs groupes, et compte alors pour chacun —, chacun avec sa condition, « au moins », « strictement » ou « au plus » (une liste), suivie
  du nombre tapé (champ numérique, flèches : 1 à 6, 0 à 6 pour « strictement » ; « strictement 0 »
  se lit « aucune » ; hors bornes, le champ passe en erreur et reprend le dernier nombre valable en
  le quittant) et ses chances exactes (hypergéométrique multivariée sur les
  cellules que forment les groupes) de les piocher, « n ex. sur 40 » ; à partir de deux groupes, « Tous les groupes à la fois » (en or). Les
  groupes font partie du deck : chaque changement passe par l'éditeur (Annuler, « Modifications non
  enregistrées », Enregistrer, brouillon) ; le nom d'un groupe est pris à Entrée ou en quittant le
  champ (Échap le rend). Une carte dont le dernier exemplaire quitte le Main quitte son groupe. En
  premier / en second est une façon de lire, gardée pour tous les decks dans le stockage de la
  fenêtre (`features/decks/hand.ts`).
  En dessous, « Tirage au hasard » : « Tirer une main » montre 5 cartes du Main deck tirées au
  hasard (« Nouvelle main » en tire une autre d'un clic), « Piocher une carte » ajoute une 6e
  (« Pioche ») pour jouer en second ; chaque groupe dit s'il est atteint ou manqué (au moins, strictement), respecté ou dépassé (au plus), icône et texte. Puis
  « Simulation » : 10 à 10 000 mains (au-delà, le temps de calcul se sent sans gain de précision)
  de la taille choisie, et deux tableaux « Par groupe » / « Par carte » : exemplaires, part des
  mains simulées qui remplissent la condition du groupe (au moins 1 par carte), chances exactes. Rien n'est
  enregistré ; un changement du Main deck range le tirage et la simulation, un changement des
  groupes recompte les mains déjà simulées (`features/decks/HandDraw.tsx`).
- **Decks — Importer / Exporter** : import d'un `.ydk` (choisi ou déposé), d'un lien `ydke://` ou
  d'une liste texte (« 3 Nom », « Nom x3 », sections) ; aperçu `Main n · Extra n · Side n`, cartes
  introuvables listées (un passcode mène à l'import de cette carte), « Importer sans les n
  cartes » ; l'import crée un nouveau deck et l'ouvre. Export en `.ydk`, `ydke://`, liste texte ou
  liste d'achat CSV (les manquantes, avec les prix), Side inclus ou non, Copier ou Télécharger ; ou
  « Feuille de tournoi (PDF) » : la feuille de Konami (française ou anglaise, les noms des cartes
  dans sa langue), le joueur (prénom, nom, COSSY ID, et le pays sur la française — retenu pour la
  prochaine feuille), l'événement et la date sur l'anglaise, « Créer le PDF » ; ce qui ne tient pas
  sur la feuille (plus de lignes de monstres qu'elle n'en a…) est dit sous les champs, rien n'est
  coupé.
- **Liste de souhaits** (`/wants`, pied de la barre latérale ; l'action principale devient « Ajouter
  un souhait ») : « Copier pour Cardmarket », « Ajouter un souhait » ; trois stats — cartes voulues,
  coût au prix du marché (en or), « Sous votre seuil » (« dont n depuis la dernière mise à jour des
  prix ») ; « Afficher : Tous / Sous mon seuil » ; tableau : carte, impression voulue (set ou « Toute
  impression », rareté ou « toute rareté »), quantité et exemplaires possédés de la cible, prix
  maximum avec l'état (« Passée sous votre seuil » en or, « Sous votre seuil » en vert, « Pas encore
  atteint »), prix du marché (or) avec sa variation depuis la mise à jour précédente, puis
  Cardmarket, Modifier, Retirer (toast « Annuler »). Une case à cocher par ligne (et dans l'en-tête,
  pour les souhaits affichés) : la même barre de sélection que la collection remplace « Afficher »
  (« n souhaits sélectionnés », cartes voulues, « Modifier en masse », « Retirer », ✕) ; la
  modification en masse change la quantité et le prix maximum (« Inchangé / Remplacer / Aucun »),
  la carte, le set et la rareté restant souhait par souhait ; retirer confirme en listant les
  souhaits, et les deux toasts offrent « Annuler ». Vide : « Votre liste de souhaits est vide ».
  Le formulaire (dialogue) : carte (autocomplétion de la Database), set (suggestions de la carte,
  vide = toutes), rareté (« Toute rareté » ou celles de la carte), quantité, prix maximum (vide =
  aucun) ; une cible déjà voulue porte la quantité au plus grand (« Déjà dans votre liste… »), et en
  modification elle est dite sous le set. On y entre aussi depuis une carte de la Database (♡) et
  depuis la vérification Possession d'un deck (« Ajouter les manquantes à ma liste de souhaits »).
  Un import de prix qui fait passer des souhaits sous leur seuil le dit par un toast « Voir la
  liste ». La copie suit le format « Wants » de Cardmarket ; le toast rappelle que la rareté et le
  prix s'y règlent carte par carte.
- **Alertes après une mise à jour** (D24) : un import de prix réussi qui fait bouger des cartes de la
  collection d'au moins le seuil le dit par un toast (« n cartes de votre collection ont bougé d'au
  moins 10 % », « x en hausse, y en baisse ») dont « Voir » ouvre **Variations de prix** : un dialogue
  qui compare les deux derniers instantanés — carte (lien vers ses exemplaires dans Ma collection),
  set et rareté, exemplaires, avant, maintenant, variation (flèche et signe, pas la couleur seule) —,
  la plus forte d'abord ; vide, il dit qu'aucune carte n'a bougé du seuil ou qu'il faut deux mises à
  jour. Une mise à jour qui fait aussi passer des souhaits sous leur seuil ne montre qu'**un toast** :
  la description ajoute « n cartes de votre liste de souhaits sont passées sous votre seuil » et les
  deux boutons deviennent « Souhaits » et « Variations ». Un import de la Database qui rend des decks
  illégaux (carte interdite, ou limitée sous le nombre d'exemplaires joués) le dit par un toast « n decks ne sont plus légaux » qui mène au deck (à
  Mes decks s'il y en a plusieurs), et sa tâche dans Paramètres › Données les liste en alerte.
- **Accueil** : au premier lancement et depuis l'Aide — ce qu'est ygo, où sont les données, et
  « Importer la Database ».

## 7. États

| État | Règle |
|---|---|
| Premier lancement | guide vers l'import de la Database (étapes 1-2-3) ; recherche et ajout désactivés |
| Collection vide | « Parcourir la Database », « Importer un CSV », astuce de saisie en série |
| Chargement | squelettes **à la forme** de la mise en page finale ; jamais sans fin : erreur après le délai |
| Aucun résultat | en-tête conservé ; message citant la recherche et les filtres ; « Retirer les filtres », « Effacer la recherche », « Chercher dans la Database » |
| Cœur injoignable | message rassurant sur les données, **Réessayer**, détail technique discret |
| Toasts | en bas à gauche, 6 s, icône et couleur du statut, une action (Annuler, Rétablir, Réessayer…), deux quand un même toast annonce deux choses (une par chose) ; `role="status"`, `alert` pour les erreurs |
| Envoi en cours | bouton en chargement, largeur stable, double envoi impossible |
| Erreur d'enregistrement | **le formulaire garde tout** ; alerte en tête avec Réessayer |
| Imports | en cours / terminé / échec (Réessayer, étapes suivantes « Non exécuté ») / interrompu (Relancer) |
| Aucun deck | « Aucun deck pour l'instant », « Nouveau deck », « Importer un deck » (`no-decks`) |
| Deck introuvable | « Ce deck n'existe plus », « Retour à mes decks » |
| Deck modifié | quitter le deck ou fermer la fenêtre demande « Enregistrer les modifications ? » (Ne pas enregistrer, Annuler, Enregistrer) ; un brouillon en `sessionStorage` survit à un rechargement et se propose à la réouverture ; un enregistrement raté garde tout et propose Réessayer |
| Points Genesys absents | état vide de la vérification Genesys (`genesys-missing`) |

Chaque état a un scénario du cœur simulé (`?scenario=`), testé et capturé.

## 8. Comportements

- **Recherche** : publiée après une pause (800 ms sous trois caractères, 300 ms au-delà) ou sur
  Entrée ; porte sur l'espace courant ; syntaxe `OR` / `|`, `"mots dans l'ordre"`, `-exclu`
  (`ARCHITECTURE.md` §6).
- **Recherches récentes** : une recherche est retenue sur Entrée, quand le focus quitte la recherche
  ou qu'on l'efface (pas à chaque pause de la frappe) ; une par espace, sans tenir compte de la
  casse, gardée par la fenêtre (`localStorage`, comme les largeurs de colonnes) et jamais par le cœur.
- **Assistant** : appliqué à « Chercher » (ou à un exemple), jamais pendant la frappe ; la barre de
  recherche n'est jamais réécrite par lui.
- **Filtres** : appliqués dès qu'ils changent ; compteur des filtres actifs ; tout l'état de
  l'écran (filtres, texte, tri, page, vue) est dans les paramètres de la route, donc dans les
  filtres enregistrés.
- **Clavier** : Ctrl+K recherche ; Ctrl+1 / 2 / 3 ouvre Collection, Database, Decks (aussi depuis
  un champ texte, pas avec une fenêtre ouverte) ; Ctrl+Z annule, Ctrl+Y / Ctrl+Maj+Z rétablit (sauf dans un champ
  texte) ; dans le formulaire, Entrée ajoute, Ctrl+Entrée ajoute et continue, Échap ferme et rend
  le focus. Tout le parcours de saisie en série se fait sans souris.
- **Valeur estimée** : calculée par le cœur, jamais recalculée par l'interface.
- **Langue des cartes** : change les noms affichés sans changer l'interface.
- **Liens** : nom → recherche ; set → filtre ; archétype → filtre ; Cardmarket → navigateur.

## 8. Thèmes

Un thème, c'est **un nom et quatre couleurs** : primaire, secondaire, accent et teinte
des fonds (seules sa teinte et sa saturation comptent, plafonnée à 0,4). `app/src/theme/derive.ts`
en déduit les 20 tokens du thème, en sombre et en clair ; les statuts et les couleurs métier ne
changent pas. Le cœur stocke ces choix, pas la palette : elle est recalculée à chaque chargement.
Les deux thèmes fournis sont des thèmes comme les autres — modifiables, renommables, supprimables
— sauf qu'ils gardent leur palette exacte de `tokens.json` tant que leurs couleurs n'ont pas
changé, et que « Rétablir l'original » les remet tels que livrés.

- **Dérivation** : fonds, surfaces et bordures dans la teinte des fonds ; le texte coloré
  (`*-text`) et le texte secondaire sont éclaircis (sombre) ou foncés (clair), teinte gardée,
  jusqu'à 4,5:1 sur **toutes** les surfaces qui portent du texte, y compris teintées de leur
  couleur (`bg-primary/18 text-primary-text`, ligne sélectionnée à 12 %) ; la bordure active
  jusqu'à 3:1. Un ton moyen sur lequel ni le blanc ni le noir n'atteint 4,5:1 voit son fond de
  bouton foncé. Testé sur un millier de couleurs tirées au hasard et des cas limites.
- **Préférences › Thème** : grille de cartes (bandeau des quatre nuances du mode courant, nom,
  « Fourni », « Fourni · modifié … » ou « Personnalisé · modifié … », coche si actif, menu `⋯`).
  Un clic applique. Menu : Modifier, Dupliquer, Renommer (petit dialogue), « Rétablir l'original »
  (thème fourni modifié), Supprimer (désactivé pour le dernier thème). Dernière carte : « Créer un
  thème ». Sous la grille, un bouton « Rétablir … » par thème fourni supprimé.
- **Dupliquer** ouvre l'éditeur sur une copie (« Nom (copie) », numérotée si besoin) : rien n'est
  créé tant qu'elle n'est pas enregistrée.
- **Éditeur** (page pleine largeur, sans barre latérale) : nom (32 caractères, compteur), « Partir
  d'un thème », les quatre couleurs (sélecteur natif + code hexa, `#` ajouté, majuscules),
  « Lisibilité (AA) » (les sept contrôles du mode de l'aperçu, puces Sombre/Clair qui comptent
  les contrôles réussis, ajustements automatiques avant → après, avertissement si l'écart est
  important), « Réglages avancés » (retouche de chaque token, par mode, avec sa valeur calculée),
  et l'aperçu : la miniature de l'application et, en taille réelle, boutons, puces, toast,
  alerte — avec les vrais composants, inerte, dans sa propre portée de variables. **L'éditeur
  garde le thème actif** : rien ne s'applique avant « Enregistrer et appliquer » (Ctrl+S).
- **Sortie** : Annuler, Échap, le fil d'Ariane ou toute navigation demandent « Quitter sans
  enregistrer ? » s'il y a des changements. Une retouche qui fait échouer un contrôle n'empêche
  pas d'enregistrer, mais le dialogue le dit d'abord.

| État | Rendu |
|---|---|
| Nom vide / déjà pris | erreur sous le champ ; « Enregistrer » désactivé |
| Code hexa invalide | erreur sous le champ ; l'aperçu garde la dernière couleur valide |
| Enregistré | retour aux Préférences, thème actif, toast avec « Revenir à l'ancien » |
| Échec d'enregistrement | toast d'erreur avec Réessayer ; l'éditeur garde tout |
| Supprimer | confirmation (qui dit si c'est le thème actif, et vers quel thème on repasse) ; toast avec Annuler, qui remet le thème tel quel |
| Thèmes illisibles | les thèmes fournis restent ; alerte « Thèmes personnalisés indisponibles » + Réessayer |
| Thème actif introuvable | retour silencieux au premier thème restant, un toast l'annonce une fois |
