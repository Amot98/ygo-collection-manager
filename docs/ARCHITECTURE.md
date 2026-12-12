# ygo — Architecture

Ce document décrit comment l'application est construite et pourquoi. Il complète
`COMMANDS.md` (le contrat entre l'interface et le cœur) et `DESIGN.md` (l'interface).

## 1. Décisions

| # | Sujet | Décision |
|---|---|---|
| D1 | Shell | **Tauri 2** : une fenêtre native, pas de navigateur, pas de serveur HTTP local |
| D2 | Cœur | **Rust**, crate `ygo-core` sans dépendance à Tauri |
| D3 | Stockage | **SQLite** (WAL, FTS5). Montants en **centimes entiers** (`i64`), jamais en flottant ; le CSV garde des décimales |
| D4 | Interface | **React 19 + TypeScript strict + Tailwind CSS v4 sur primitives Radix** (composants façon shadcn gardés dans le dépôt) — voir `DESIGN.md` |
| D5 | Données | Un seul dossier, **`~/.ygo`** (`YGO_HOME` pour un autre) : `ygo.sqlite`, `images/`, `sheets/` (D25), `logs/` |
| D6 | Échange | La collection entre et sort en **CSV** (un seul dialecte, `collection/csv.rs`) : un export se réimporte toujours tel quel, dates de création et de modification comprises (au jour près) |
| D7 | Installation | Installeur NSIS **par utilisateur** (sans administrateur), identifiant `app.ygo.desktop` |
| D8 | Mises à jour | **`tauri-plugin-updater`** : manifeste et installeurs signés sur GitHub Releases, installation seulement quand l'utilisateur clique ; désactivable |
| D9 | Tests | Cœur testé par `cargo test` ; interface testée sur un cœur simulé (composants, écrans, accessibilité, captures) ; smoke tests sur le binaire réel |
| D10 | Valeur estimée | **Σ quantité × tendance Cardmarket** de l'impression `(set, passcode)` dans le dernier instantané — le produit de la rareté de la ligne quand elle est connue (`prices/rarity.rs`), sinon l'impression de base (plus petite `version`, puis plus petit `idProduct`) ; sans prix, le prix saisi. L'export Cardmarket ne porte pas la rareté : elle est déduite des impressions de la Database (voir « Prix »). La valeur déclarée (Σ prix saisi) reste affichée |
| D11 | Historique des prix | Chaque import Cardmarket est un **instantané daté** ; les 12 derniers sont gardés. La sparkline relie les tendances d'une impression d'un instantané à l'autre, plus `avg30 → avg7 → avg1 → trend` du dernier |
| D12 | Plateformes | **Windows d'abord** ; macOS et Linux compilent, sans installeur pour l'instant |
| D13 | Distribution | Pas de CI : `scripts/release.ps1` vérifie tout, construit, signe et publie sur **GitHub Releases** (`Amot98/ygo-collection-manager`, public) |
| D14 | Sauvegarde | **Automatique, en CSV, dans un dossier choisi** (`backup.rs`) : `ygo-collection.csv` réécrit quand le contenu change (empreinte du CSV, vérifiée toutes les 30 s par un fil du cœur et à la fermeture), plus une copie datée par jour (`ygo-collection-AAAA-MM-JJ.csv`, 7 gardées). Pas de réseau ni de compte : un dossier synchronisé (Google Drive, OneDrive…) met la copie en ligne. La base elle-même n'y est jamais copiée (un client de synchronisation qui envoie un SQLite en cours d'écriture peut le corrompre) |
| D15 | Évolution de la valeur | **Les lignes d'aujourd'hui, au prix de chaque instantané gardé** (`collection/value.rs`) : un point par instantané (D11), daté de l'export, calculé comme D10 (tendance du produit de la rareté, sinon de l'impression de base, sinon le prix saisi ; les instantanés antérieurs à la 1.4.2 n'ont pas de rareté) sur les lignes que la recherche et les filtres trouvent. La courbe montre ce que le marché a fait de ce que l'on possède, pas les ajouts ni les retraits ; elle ne remonte pas plus loin que les 12 instantanés gardés. Rien n'est enregistré : tout se déduit de `card_prices` |
| D16 | Complétion des sets | **Une carte d'un set est possédée dès qu'un exemplaire trouvé porte ce set et ce passcode**, quelles que soient la rareté et le numéro (`collection/completion.rs`). Les cartes d'un set sont les passcodes distincts de `set_cards` ; seuls les sets dont on possède au moins une carte sont listés, les plus avancés d'abord, puis les plus récents. Les exemplaires comptés sont ceux que la recherche et les filtres trouvent (« complet en FR », « en 1re édition »…) ; un exemplaire sous un code de set inconnu, ou d'une carte que la Database n'imprime pas dans ce set, ne compte pas. Coût pour compléter : Σ, sur les cartes manquantes, de la tendance la plus basse de leurs impressions dans le set (dernier instantané) ; les cartes sans prix sont comptées à part |
| D17 | Prix téléchargés | **Les trois fichiers du catalogue public de Cardmarket** (`downloads.s3.cardmarket.com/productCatalog`, jeu 3) sont téléchargés par le cœur (`prices/download.rs`, étape `DOWNLOAD`, ≈ 30 Mo, délai et taille plafonnés comme pour la Database), dans un dossier à eux du répertoire temporaire du système, supprimé quand la tâche se termine ; puis importés comme des fichiers choisis. Rien n'est écrit dans `~/.ygo` hors l'instantané. L'import de fichiers choisis reste possible. `YGO_UPSTREAM_BASE` sert le catalogue sous `{base}/cardmarket` |
| D18 | Statistiques de la collection | **Les exemplaires trouvés, répartis par rareté, langue, état, set et archétype** (`collection/breakdown.rs`), chaque part comptée en exemplaires (Σ quantité), en lignes et en valeur estimée (Σ quantité × tendance du dernier instantané, le prix saisi à défaut, D10) — la même valeur que la bande de stats, si bien que les parts d'une dimension s'additionnent à elle. Raretés, langues et états dans l'ordre de leur vocabulaire ; sets et archétypes les plus gros d'abord (les lignes sans archétype à part). Les lignes sont lues une fois et comptées en Rust : cinq `group by` évalueraient cinq fois la tendance de chaque ligne. Le graphique de chaque statistique (barres, histogramme, camembert) est une préférence (`Settings.statsCharts`), exportée et importée avec les autres |
| D19 | Decks | **Dans la même base que la collection** (`decks`, `deck_cards` : une ligne par exemplaire, zone et position ; `deck_hand_groups` et `deck_hand_cards` : les groupes de la main de départ, enregistrés avec le deck), hors journal. Règles du format Avancé (40–60 / 15 / 15, 3 exemplaires cumulés entre Main, Extra et Side, banlist TCG de la Database, monstres Fusion, Synchro, Xyz et Lien dans l'Extra) écrites deux fois : en Rust pour les résumés (`decks/rules.rs`), en TypeScript pour l'éditeur, qui les évalue à chaque glisser (`features/decks/rules.ts`). Valeur d'un deck : Σ, par exemplaire, de la tendance la plus basse de la carte (dernier instantané) |
| D20 | Points Genesys | **La liste de YGOPRODeck** (`cardinfo.php?format=genesys&misc=yes`, ≈ 25 Mo), portée `GENESYS` de l'import de la Database : Konami ne publie sa liste que dans son deck builder web, sans format exploitable, et YGOPRODeck la donne par passcode, sans rapprochement par nom. Remplacée en entier à chaque import (`genesys_points`, seulement les cartes à points), datée par l'import (`database_imports`, source `GENESYS`). Le même import note les monstres Pendule (`cards.pendulum`, aussi écrit par l'import des cartes) : Genesys interdit Pendule et Lien. Genesys n'est qu'une vérification, jamais un refus ; le plafond (100 par défaut) est une préférence |
| D21 | Ajouter depuis une photo | **L'OCR intégré à Windows (`Windows.Media.Ocr`), lu en passes, sans réseau** (`recognize/`) : rien à embarquer, l'installeur garde sa taille. La photo est lue telle quelle, puis contraste local relevé (pleine et demi-taille) jusqu'à ce qu'un code soit confirmé ; une photo de côté ou à l'envers est tournée jusqu'à ce que son texte se lise (mots courants). Indices, du plus fort au plus faible : le **code imprimé** (`LOB-FR001`, confusions O/0, I/1, S/5… corrigées, tiret perdu toléré), confirmé par le nom ou le passcode lus aussi ; le **nom** dans une des six langues, lu dans le titre ou cité entre guillemets dans l'effet (le titre en relief brillant ne se lit souvent pas), à 25 % d'erreurs près ; le **passcode** (ses 7 derniers chiffres suffisent). Un texte d'effet cite d'autres cartes (matériels, cartes associées) : quand plusieurs cartes sont nommées, celle dont le texte se lit sur la photo (au moins 40 % de ses mots de 4 lettres ou plus, 15 points devant la suivante) passe avant les noms cités. L'impression est celle du code lu, sinon celle dont le code de set se voit (une erreur près), sinon l'unique impression de la carte, sinon à choisir. La langue est celle du code, sinon celle du texte. Rien n'est écrit : le résultat remplit le formulaire, que l'utilisateur valide. Hors Windows : `OCR_UNAVAILABLE`. Mesuré sur 10 photos de téléphone (cartes brillantes sous sleeve comprises) : la bonne carte 9 fois sur 9, l'impression 6 fois, à choisir les 3 autres, 0,5 à 4 s |
| D22 | Dossier de numérisation | **Un dossier de photos lu par le cœur, jamais écrit** (`scan.rs`, réglage `scanDir`, propre à l'ordinateur : hors du fichier de préférences exporté). Proposé : le dossier Caméra qu'« Lien avec Windows » reflète du téléphone relié (`~\CrossDevice\<téléphone>\storage\DCIM\Camera`, des fichiers à la demande : la liste est instantanée et ne télécharge rien, lire une photo la télécharge, ≈ 1,5 s en Wi-Fi). Windows ne signale pas leur arrivée : un fil du cœur **liste le dossier toutes les 5 s** (noms seulement : demander plus à un fichier à la demande peut le télécharger) ; les photos arrivent environ 3 min après la prise de vue. **Seules les photos prises après le choix du dossier** sont lues (les autres sont notées `BEFORE`) ; choisir de nouveau un dossier repart de ses photos suivantes. Chaque nouvelle photo est lue une fois (D21) et son résultat gardé (`scan_photos`, hors journal) ; elle attend dans « Photos à valider » jusqu'à être ajoutée (le formulaire, rempli d'après elle, la retire) ou ignorée. Rien n'entre dans la collection sans l'utilisateur : la rareté (souvent), l'état et le prix ne se lisent pas sur une photo. Les photos sans carte reconnue ne réclament pas l'attention (le bouton ne compte que les cartes et les lectures en cours) |
| D23 | Liste de souhaits | **Une table `wants`, une ligne par cible** (carte, set ou non, rareté ou non : index unique sur `coalesce`), hors journal comme les decks ; ajouter une cible déjà voulue garde la plus grande quantité et le nouveau maximum, ce qui rend « Ajouter les manquantes » d'un deck sans effet au second clic. Prix d'un souhait : la tendance la plus basse, dans le dernier instantané, des produits Cardmarket qui correspondent à la cible (rareté choisie par l'utilisateur d'abord, produits retirés exclus), sans repli sur l'impression de base. **« Sous votre seuil »** : ce prix ≤ le maximum ; **« passée sous votre seuil »** : en plus, la tendance la plus basse de la cible dans l'instantané précédent dépassait le maximum — calculé à la lecture, aucun état à tenir. La fenêtre l'annonce par un toast à la fin d'un import de prix réussi. Export : le format « Wants » de Cardmarket (`3x Nom anglais (Extension)`), qui ne porte ni rareté ni prix |
| D24 | Alertes après une mise à jour | **Calculées, jamais stockées.** Variations de prix : les impressions de la collection (carte, set, rareté) dont la tendance a bougé d'au moins le seuil des préférences (`priceAlertPercent`, 10 % par défaut, 1–1 000) entre les deux derniers instantanés, lues à la demande (`get_price_moves`) ; une impression sans prix dans l'un des deux n'est pas une variation. Decks touchés par la banlist : un import de la Database (sauf `GENESYS`) lit les problèmes de banlist de chaque deck (`banned`, `tooManyCopies`, `decks/rules.rs`) avant de commencer et après avoir fini, quelle que soit l'issue ; les nouveaux vont dans l'`ImportJob` (`affectedDecks`), donc en mémoire comme la tâche — la liste des decks les montre de toute façon invalides. La fenêtre annonce l'un et l'autre par un toast à la fin de l'import |
| D25 | Feuille de deck de tournoi | **Le PDF de Konami, rempli, jamais redessiné** (`decks/sheet/`). Les deux feuilles « Constructed Deck List » de Konami Europe (française et anglaise), téléchargées depuis yugioh-card.com la première fois puis gardées dans `sheets/` ; rien n'est livré avec l'installeur. L'anglaise est un formulaire : ses champs reçoivent leur valeur et une apparence dessinée (lisible dans tout lecteur, encore modifiable) ; la française n'a pas de champs : le texte est écrit dans ses cases, aux positions mesurées sur le fichier publié. Une feuille qui ne se reconnaît plus (champs absents, autre format de page, autres libellés) est refusée en `DECK_SHEET_UNKNOWN` plutôt que remplie au mauvais endroit. Noms des cartes dans la langue de la feuille (l'anglais à défaut de traduction), chaque carte une fois avec son nombre d'exemplaires — les illustrations alternatives sur la ligne de leur carte —, le Main deck réparti en monstres, magies et pièges. Une colonne a 20 lignes (française) ou 18 (anglaise), 15 pour l'Extra et le Side : un deck qui en demande plus est refusé (`too_many_lines`), jamais coupé. Un nom trop long est réduit (9 à 6 pt) puis resserré, jamais tronqué. Police Helvetica en WinAnsi (pas de police à embarquer) : un caractère hors de cet encodage devient sa lettre sans accent, sinon `?`. Le joueur (prénom, nom, COSSY ID, pays) est retenu dans les préférences (`deckSheetPlayer`), propre à l'ordinateur : hors du fichier de préférences exporté |
| D26 | Assistant de recherche | **Une demande en langage courant, français ou anglais, lue par des règles du cœur, jamais par un modèle** (`search_reading/`) : vocabulaire fermé, hors ligne, testable. Elle arrive par le bouton « Assistant », à part de la barre de recherche, qui reste une recherche de nom (`search_syntax.rs`). Le lexique (`search_reading/lexicon.rs`) donne au moins un mot français et un mot anglais à chaque valeur du vocabulaire (un test le vérifie), avec pluriels et féminins ; les codes (`NM`, `UR`, `FR`, `LOB`) ne se lisent qu'en majuscules, comme `OR`, et un code de set doit exister. Règles : **R1** une comparaison (`atk ≥ 2500`, `prix > 5`, `niveau 8`, `5 €`, `entre 5 et 10 €`) n'est qu'un filtre ; **R2** tout autre mot, expression ou code compris vaut *son filtre ou ces mots dans le nom*, si bien qu'une carte n'est jamais perdue pour un mot du vocabulaire dans son nom (Dark Hole, Monster Reborn, Toon World) ; **R3** quand tous les mots sont compris, ils se lisent ensemble : tous comme filtres, ou tous dans le nom ; **R4** sinon chaque partie vaut son filtre ou ses mots dans le nom, les mots restants sont cherchés dans le nom ; **R5** guillemets, `-mot` et un `OR` qui mêle compris et non compris ne sont jamais lus (un `OR` entre valeurs d'une même dimension l'est : `lumière OR ténèbres`). Une valeur après son mot-guide (`type dragon`, `état nm`) et un set dans la Database (ses impressions, comme le filtre de set) ne sont que des filtres. Les mots qui ne disent rien (`les`, `mes`, `cartes`, `the`) ne sont jamais exigés dans le nom. Sens choisis : « prix » est le prix que l'écran montre (prix unitaire saisi dans la collection, « dès X € » dans la Database), « cote », « marché », « tendance » la tendance Cardmarket ; « doubles » = quantité ≥ 2 sur une ligne (exemplaires possédés dans la Database) ; « niveau » exclut Xyz et Lien, « rang N » est un Xyz, « lien N » un Lien ; « pendule » tout monstre Pendule ; « normal(e) », « rituel(le) » sont un sort à côté de « magie » ou « piège », un monstre sinon ; une valeur exacte sans opérateur ; `> 5 €` = au moins 5,01 €. Ce qu'un espace ne connaît pas (langue, état, édition dans la Database ; possession dans la collection) est dit, ni appliqué ni exigé dans le nom ; dans la Database, un mot courant d'état ou de langue (`bonne`, `good`) reste un mot du nom. Une négation ne vaut que pour la possession (`pas possédées`) ; ailleurs la partie niée est écartée et dite, jamais lue à l'envers. La lecture revient avec ses corrections toutes écrites : la demande sans une partie, ou avec ses mots entre guillemets. Elle n'écrit rien et n'échoue jamais |

Choix de comportement à connaître :

- **Recherche** : les mots d'un caractère sont ignorés s'il reste un autre mot (saisie au fil de la
  frappe) ; une requête d'un seul caractère ne trouve rien.
- **Tri** : sur un champ facultatif (archétype), les valeurs absentes viennent **en dernier** dans
  les deux sens. Rareté, langue et état se trient dans l'ordre de leur vocabulaire (de Commune à
  la plus rare, FR d'abord, MT → PO), pas alphabétiquement. Le tri par nom dans une langue suit le
  nom affiché (anglais quand la carte n'est pas traduite).
- **Journal** : une modification qui ne change rien n'est pas journalisée.
- **Codes de set** : jusqu'à 8 caractères, mis en majuscules à l'écriture.
- **Raretés amont** : une étiquette inconnue de la table d'alias est reconnue si elle épelle une
  constante (`Gold Secret Rare` → `GOLD_SECRET_RARE`), sinon `UNKNOWN`. YGOPRODeck écrit parfois
  une note à la place de la rareté (`New`, `Reprint`, `2`) : une ligne `UNKNOWN` est ignorée quand
  la carte a une rareté connue au même numéro du set, gardée sinon (la carte quitterait le set ;
  migration V12 pour celles déjà importées). Un import qui apporte une rareté connue à un numéro
  efface l'impression `UNKNOWN` qui s'y trouvait, et son retrait éventuel (YGOPRODeck a remplacé
  sa note, ou cette version lit une étiquette qu'une ancienne ignorait : Platinum Rare depuis
  1.5.6). Une impression `UNKNOWN` se retire et se rétablit comme une autre. Les impressions Overframe
  comptent comme Ultra Rare et Starlight Rare : ni YGOPRODeck ni Cardmarket ne les distinguent.
  Overframe Ultra Rare et Overframe Starlight Rare (de nouveau depuis 1.5.3, retirées par la
  migration V3) sont des raretés que l'utilisateur choisit, proposées partout comme les autres.
- **Database** : la carte « ??? » de YGOPRODeck (cartes non révélées des decklists) n'est pas
  importée.
- **Rapprochement des prix** : à égalité, l'ordre des candidats est alphabétique, pour un résultat
  reproductible d'un import à l'autre.
- **Database** : les filtres de monstre (attribut, type, capacité, niveau, ATK, DEF) n'existent
  que quand un cadre de monstre est coché ; possession et rareté, qu'avec un set (le cœur accepte
  la possession sans set, toutes impressions comptées, pour le panneau du deck builder).
- **Fichiers** : choisis dans la boîte de dialogue native, lus en place par le cœur.
- **Formulaire** : Entrée ajoute et ferme, Ctrl+Entrée ajoute et continue (saisie en série),
  Échap ferme.

- **Decks** : un deck invalide s'enregistre (brouillon), signalé partout. Le cœur ne refuse que la
  structure (nom, 60 / 15 / 15 au plus, passcodes connus). Pas de journal : le deck builder a sa
  propre pile Annuler/Rétablir pendant l'édition, et « Annuler » une suppression recrée le deck.
- **Cartes d'un deck** : jamais de jeton ni de carte Compétence (refusés par le cœur, ignorés à
  l'import). La couverture choisie est une carte du deck ; sans elle, la première carte.
- **Possession d'un deck** : les exemplaires possédés (toutes impressions) vont au Main, puis à
  l'Extra, puis au Side, dans l'ordre d'affichage.

## 2. Vue d'ensemble

```
app/ (React)  ──invoke / events──▶  src-tauri/ (commandes, état, plugins)  ──▶  crates/ygo-core
     ▲                                     │                                         │
     └──── ygo://localhost/{passcode} ◀────────┘                              SQLite + ~/.ygo/images
```

- **Un processus.** Pas de serveur HTTP, pas de sidecar. Le WebView ne charge que les ressources
  embarquées et le protocole `ygo`.
- **`ygo-core` ne dépend pas de Tauri.** Il expose des services synchrones sur une `Db` et des
  imports sur leur propre thread qui publient leur progression via un `JobSink` ; `src-tauri`
  l'implémente en émettant des événements. Le cœur est testable seul et pilotable par `ygo-cli`.

## 3. Crates

| Usage | Crate | Note |
|---|---|---|
| Shell | `tauri` 2, `tauri-plugin-{dialog,opener,single-instance,window-state,log,updater}` | |
| Contrat TS | `specta`, `tauri-specta` | génère `app/src/bindings.ts` (commité) au lancement en debug et par `cargo test -p ygo` |
| SQLite | `rusqlite` (`bundled`, FTS5 inclus), `rusqlite_migration` | une connexion d'écriture + un pool de lecture (`r2d2_sqlite`) |
| HTTP | `reqwest` bloquant (`rustls`, `gzip`) | délai et taille maximale explicites sur chaque appel |
| Données | `serde`, `serde_json` (lecture en flux), `csv`, `uuid` (v7), `time`, `unicode-normalization` | |
| Logs | `tracing` dans le cœur, `tauri-plugin-log` comme unique sortie | `~/.ygo/logs/ygo-desktop.log`, 10 Mo × 7 fichiers ; les logs du front passent par le même plugin |
| Erreurs | `thiserror` | |

## 4. Organisation du code

```
Cargo.toml                    workspace, version unique
crates/ygo-core/src/
  lib.rs                      Core { db, home, … } : point d'entrée
  error.rs                    AppError + ErrorCode
  home.rs                     ~/.ygo (YGO_HOME), dossiers
  storage/                    Db, pragmas, migrations/ (V1__schema.sql…), fonction SQL fold
  text.rs                     normalisation (minuscules + suppression des diacritiques), découpage de requête
  collection/                 lignes, fusion, recherche, totaux, possession, CSV, filtres enregistrés
  history/                    journal par états : record, undo, redo, rewind, revert, prune
  database/                   import (sets, cartes, traductions, illustrations, banlist, points Genesys), recherche
  decks/                      decks : enregistrement, résumés, règles du jeu (rules.rs)
  wants/                      liste de souhaits (D23) : cibles, fusion, prix et seuil
  prices/                     fichiers Cardmarket, rapprochement, instantanés, requêtes
  imports/                    registre des tâches, étapes, verrou, annulation
  images.rs                   cache, téléchargement à la demande
  settings.rs                 préférences
  backup.rs                   sauvegarde automatique en CSV dans un dossier choisi (D14)
  themes.rs                   thèmes personnalisés : nom, 4 couleurs, retouches ; validation
  scan.rs                     dossier de numérisation (D22) : liste, nouvelles photos, « Photos à valider »
  search_reading/             assistant de recherche (D26) : lexique FR/EN, lecture d'une demande en filtres
  recognize/                  carte sur une photo (D21) : OCR Windows (ocr.rs), contraste (contrast.rs), lecture du texte (reading.rs)
crates/ygo-cli/               outil de développement : une opération du cœur, en JSON
src-tauri/src/
  lib.rs, commands/*.rs       une fonction par commande, validation d'entrée → ygo-core
app/                          l'interface (voir app/CLAUDE.md et DESIGN.md)
```

Dépendances internes à sens unique : `history → collection`, `prices → database`,
`collection → database` (lecture seule, pour prix et impressions), tout le monde → `storage`.

## 5. Schéma SQLite

Migrations dans `crates/ygo-core/src/storage/migrations/`, en ajout seulement : `V1__schema.sql`
(base), `V2__change_fields.sql` (champs modifiés par un changement), `V3__…` (nettoyage de
la Database et des raretés), `V4__rename_catalogue_to_database.sql` (le catalogue devient la
Database : table `database_imports`, portées des filtres enregistrés `COLLECTION` et `DATABASE`),
`V5__decks_and_genesys.sql` (decks, points Genesys, `cards.pendulum`), `V6__price_rarity.sql`
(rareté des produits Cardmarket), `V7__price_rarity_choices.sql` (rareté choisie par l'utilisateur),
`V8__cardmarket_expansions.sql` (nom des extensions Cardmarket), `V9__printing_corrections.sql`
(impressions ajoutées ou retirées par l'utilisateur), `V10__scan_folder.sql` (dossier de
numérisation), `V11__price_products_removed.sql` (produits Cardmarket retirés des prix par
l'utilisateur), `V12__unknown_printings_beside_a_rarity.sql` (impressions `UNKNOWN` à côté d'une
rareté connue, supprimées), `V13__deck_hand_groups.sql` (groupes de la main de départ des decks), `V14__wants.sql` (liste de
souhaits), `V15__hand_groups_at_most_and_shared_cards.sql` (groupes de la main de départ « au moins »,
« strictement » ou « au plus », une carte dans plusieurs groupes ; les groupes existants restent « au moins »), `V16__hand_groups_up_to_six.sql` (un groupe nomme
jusqu'à 6 cartes ; « au plus 0 » devient « strictement 0 »).

Connexion : `journal_mode=WAL`, `foreign_keys=ON`, `busy_timeout=5000`, `synchronous=NORMAL`.
Fonction SQL `fold(text)` enregistrée sur chaque connexion (minuscules + suppression des
diacritiques), utilisée pour les colonnes `*_sort` et les égalités insensibles à la casse.

```sql
create table meta (key text primary key, value text not null);      -- schema_app_version, created_by

create table collections (
  id text primary key, created_at text not null, updated_at text not null
);

create table collection_cards (
  id            text    primary key,                 -- UUID, conservé à la restauration
  collection_id text    not null references collections(id),
  passcode      integer not null check (passcode > 0),
  name          text    not null check (length(name) between 1 and 100),
  name_sort     text    not null,                     -- fold(name)
  language      text    not null,
  quantity      integer not null check (quantity >= 1),
  set_code      text    not null check (length(set_code) between 1 and 8),
  rarity        text    not null,
  first_edition integer not null check (first_edition in (0,1)),
  condition     text    not null,
  archetype     text    check (archetype is null or length(archetype) <= 100),
  price_cents   integer not null check (price_cents >= 0),
  comment       text    check (comment is null or length(comment) <= 100),
  version       integer not null default 1,
  created_at    text    not null,
  updated_at    text    not null,
  constraint uk_collection_cards_printing
    unique (collection_id, passcode, language, set_code, rarity, first_edition, condition)
);
create index idx_collection_cards_passcode on collection_cards (collection_id, passcode);

create virtual table collection_cards_fts using fts5(
  name, comment, content='collection_cards', content_rowid='rowid',
  tokenize="unicode61 remove_diacritics 2", prefix='2 3 4'
);
-- triggers ai/ad/au maintenant collection_cards_fts

create table collection_changes (
  id text primary key, collection_id text not null references collections(id),
  sequence integer not null, kind text not null, card_count integer not null,
  summary text, source text,                          -- summary : plus écrit depuis 1.2.1 (noms lus dans les entrées) ; source : nom du fichier pour IMPORT
  undone integer not null, created_at text not null,
  fields text,                                        -- champs modifiés (UPDATE, BULK_UPDATE)
  constraint uk_collection_changes_sequence unique (collection_id, sequence)
);
create table collection_change_entries (
  id integer primary key, change_id text not null references collection_changes(id) on delete cascade,
  card_id text not null, before_json text, after_json text   -- ligne complète, null = absente
);
create index idx_change_entries_change on collection_change_entries (change_id);

create table saved_filters (
  id text primary key, collection_id text not null references collections(id),
  scope text not null, name text not null check (length(name) between 1 and 60),
  state_json text not null, created_at text not null,
  constraint uk_saved_filters_scope_name unique (collection_id, scope, name)
);

create table cards (
  passcode integer primary key, name text not null, name_sort text not null,
  description text, pendulum_text text, frame text not null, attribute text, type text,
  level integer, atk integer, def integer, ban_tcg integer not null default 3,
  extra integer not null, archetype text, updated_at text not null,
  pendulum integer not null default 0                    -- V5 : Pendule, quel que soit le cadre
);
create table card_subtypes (
  passcode integer not null references cards(passcode) on delete cascade, subtype text not null,
  primary key (passcode, subtype)
);
create table card_translations (
  passcode integer not null references cards(passcode) on delete cascade, lang text not null,
  name text not null, name_sort text not null, description text, pendulum_text text,
  primary key (passcode, lang)
);
create virtual table cards_fts using fts5(               -- une ligne par (carte, langue), 'en' compris
  name, passcode unindexed, lang unindexed,
  tokenize="unicode61 remove_diacritics 2", prefix='2 3 4'
);
create index idx_cards_archetype on cards (archetype);

create table sets (
  code text primary key, name text not null, total_cards integer not null, release_date text
);
create table set_cards (
  id integer primary key, set_code text not null references sets(code), passcode integer not null,
  number text not null, rarity text not null,
  constraint uk_set_cards_printing unique (set_code, passcode, number, rarity)
);
create index idx_set_cards_passcode on set_cards (passcode);

create table database_imports (source text primary key, completed_at text not null, duration_ms integer);
                                                         -- source : DATABASE (import complet), GENESYS (liste de points)
create table genesys_points (passcode integer primary key, points integer not null);  -- seulement > 0

create table decks (
  id text primary key, name text not null check (length(name) between 1 and 64),
  created_at text not null, updated_at text not null
);
create table deck_cards (                                -- une ligne par exemplaire
  deck_id text not null references decks(id) on delete cascade,
  zone text not null check (zone in ('MAIN','EXTRA','SIDE')), position integer not null,
  passcode integer not null, primary key (deck_id, zone, position)
);
create table deck_hand_groups (                          -- V13, V15, V16 : la main de départ, 4 groupes au plus
  deck_id text not null references decks(id) on delete cascade, position integer not null,
  name text not null, bound text not null /* AT_LEAST, AT_MOST (1–6) | EXACTLY (0–6) */,
  bound_count integer not null, primary key (deck_id, position)
);
create table deck_hand_cards (                           -- une carte du Main, une fois par groupe
  deck_id text not null, group_position integer not null, position integer not null,
  passcode integer not null, primary key (deck_id, group_position, passcode),
  foreign key (deck_id, group_position) references deck_hand_groups (deck_id, position) on delete cascade
);

create table price_snapshots (
  id integer primary key, imported_at text not null, export_created_at text,
  matched integer not null, unmatched integer not null, sets_resolved integer not null
);
create table card_prices (
  snapshot_id integer not null references price_snapshots(id) on delete cascade,
  id_product integer not null, passcode integer not null, set_code text not null,
  id_expansion integer not null, product_name text not null, version integer,
  exact_match integer not null, avg_cents integer, low_cents integer, trend_cents integer,
  avg1_cents integer, avg7_cents integer, avg30_cents integer,
  rarity text, rarity_estimated integer not null default 0,   -- V6
  primary key (snapshot_id, id_product)
);
create index idx_card_prices_set_passcode on card_prices (snapshot_id, set_code, passcode);
create index idx_card_prices_passcode on card_prices (snapshot_id, passcode);
create table price_rarity_choices (                          -- V7 : la rareté choisie par l'utilisateur
  id_product integer primary key, rarity text not null, chosen_at text not null
);
create table price_products_removed (                         -- V11 : les produits retirés par l'utilisateur
  id_product integer primary key, removed_at text not null
);
create table cardmarket_expansions (                         -- V8 : le nom de chaque extension Cardmarket
  id_expansion integer primary key, name text not null
);
create table printing_corrections (                          -- V9 : les impressions corrigées par l'utilisateur
  set_code text not null, passcode integer not null, number text not null, rarity text not null,
  action text not null check (action in ('ADD', 'REMOVE')), corrected_at text not null,
  primary key (set_code, passcode, number, rarity)
);

create table wants (                                          -- V14 : la liste de souhaits (D23)
  id text primary key, passcode integer not null, set_code text, rarity text,
  quantity integer not null check (quantity between 1 and 99), max_price_cents integer,
  created_at text not null, updated_at text not null
);
create unique index uk_wants_target on wants (passcode, coalesce(set_code, ''), coalesce(rarity, ''));

create table settings (key text primary key, value_json text not null);
```

`settings` tient deux clés : `preferences` (langues, mode, thème actif, preset du formulaire…) et
`themes` (les thèmes modifiés ou créés, et les thèmes fournis supprimés, en JSON). Une valeur illisible est journalisée et lue
comme la valeur par défaut, sans bloquer l'application.

Enums en `text` sans `check` (une nouvelle rareté = une constante Rust). Une base écrite par une
version plus récente de l'application refuse de s'ouvrir avec `DATABASE_TOO_NEW`.

## 6. Règles métier

- **Fusion** : `INSERT … ON CONFLICT (uk_collection_cards_printing) DO UPDATE SET quantity =
  quantity + excluded.quantity, version = version + 1, updated_at = …` — la contrainte elle-même
  est le critère de fusion, elle ne peut pas diverger de la clé.
- **Conflit en modification** : un `UPDATE` qui viole la contrainte → `CONFLICT_PRINTING` avec
  l'id de la ligne existante.
- **Version** : `update_card` exige `expectedVersion` ; écart → `STALE_VERSION`.
- **Journal** : chaque commande qui modifie ouvre une transaction, appelle le service et enregistre
  le changement avant `COMMIT`. Restaurer = `INSERT` avec l'id et `created_at` d'origine. Les
  suppressions d'un changement passent avant ses restaurations. 100 changements gardés.
- **Recherche collection** : `q` numérique → passcode exact d'abord ; sinon la syntaxe de
  recherche (`search_syntax.rs`) sur la colonne `name` : chaque mot ≥ 2 caractères devient
  `"mot"*`, combinés en ET ; `OR` **en majuscules** (« or » est un mot français) ou `|` entre
  deux alternatives, plus prioritaire que le ET (`despia OR marqué dragon` = `(despia OR marqué)
  dragon`) ; `"mots entre guillemets"` → ces mots dans cet ordre, le dernier en préfixe, les mots
  d'une lettre gardés ; `-mot` exclut, seulement à côté d'un terme cherché (`-mot` seul ne trouve
  rien). Le texte saisi n'atteint jamais FTS5 tel quel : chaque mot est reconstruit entre
  guillemets, aucune saisie ne fait échouer la requête. Filtre commentaire : même syntaxe sur
  `comment`. La demande de l'assistant (`ask`, D26) restreint en plus (`collection/ask.rs`) : ce que
  la carte est (cadre, attribut, niveau, ATK…) se lit dans la Database par le passcode de la ligne
  — une ligne que la Database ne connaît pas n'y répond que par son nom ; sans tri choisi, les
  lignes dont le nom correspond à toute la demande passent d'abord. Totaux (`Σ quantité`, valeur
  déclarée, valeur estimée) calculés par la même requête filtrée, sans pagination ; évolution de
  la valeur, complétion des sets et statistiques suivent la même recherche, demande comprise.
- **Recherche Database** : idem sur `cards_fts`, langue demandée **ou** anglais, le nom traduit
  pesant double (`bm25` pondéré) ; une requête faite d'**un seul** bloc entre guillemets,
  `"nom exact"`, → égalité sur `fold(name)` ; des guillemets parmi d'autres termes (`"Despia" OR
  "Marqué"`) sont des groupes de mots de la syntaxe. Tri `NAME` sur le nom
  de la langue demandée, repli anglais. La demande de l'assistant (`ask`, D26) restreint en plus
  (`database/ask.rs`) : un set qu'elle nomme est le set de la recherche (ses impressions), sauf si
  le filtre de set est choisi ; une rareté est celle des impressions du set, ou sans set une rareté
  imprimée au moins une fois ; le prix est celui affiché (« dès X € », le moins cher du dernier
  instantané ; l'impression de base du set avec un set) ; quantité et possession comptent les
  exemplaires possédés (du set, avec un set). Sans tri choisi, les cartes dont le nom correspond à
  toute la demande passent d'abord.
- **Tris** : liste de `(champ, sens)` ; absents en dernier dans les deux sens ; départage final
  par id/passcode.
- **ATK / DEF « ? »** : stockées -1 comme chez YGOPRODeck, affichées « ? ». Elles ne sont dans
  aucune plage ATK/DEF des filtres et se trient en dernier dans les deux sens, avant les cartes
  sans ATK/DEF (magies, pièges).
- **Imports** : un verrou par type d'import, pris par la commande, libéré par un garde `Drop` dans
  la tâche, quoi qui la termine. Tâches en mémoire (20 dernières). Un import de la Database arrêté
  garde ce qu'il a écrit. Un import de prix s'arrête entre deux téléchargements et entre deux
  étapes, sans rien écrire ; une fois l'étape `PRICES` commencée (l'écriture), l'arrêt est refusé
  (`IMPORT_NOT_CANCELLABLE`).
- **Un code, plusieurs sets** : YGOPRODeck range plusieurs sets sous un même code (`SDY` est
  « Starter Deck: Yugi » et une promotion d'une carte, `LOB` aussi sa réédition 25e anniversaire),
  et les impressions du code sont celles de tous. Le set (`sets`, une ligne par code) prend le nom
  et la date de celui qui a le plus de cartes, puis du plus ancien, puis du premier listé — jamais
  du dernier lu, qui nommait `SDY` d'après la promotion et faussait le rapprochement des prix.
- **Prix** : rien dans un export Cardmarket ne porte un passcode ni un code de set ; la seule
  jointure est le nom anglais. Deux passes : les extensions Cardmarket sont rapprochées des sets
  (par les noms de leurs produits scellés), puis chaque produit d'une carte de ce set. Une
  extension dont les produits scellés ne nomment aucun set (promotions, Duel Terminal, tins…) est
  reconnue **par ses cartes** : le seul set qui en contient au moins 90 %, à au moins 50 % de
  ressemblance (cartes communes sur cartes des deux listes) et 10 points devant le suivant ; jamais
  une édition japonaise, OCG ou coréenne, jamais un set déjà trouvé par nom, et deux extensions
  aussi proches d'un même set le laissent à aucune (`resolvedByContent`). À l'inverse, un set
  trouvé par nom qui ne contient pas le quart des cartes de l'extension est refusé : les noms se
  ressemblent par hasard. Les produits d'une extension sans set sont comptés à part (`noSet` :
  surtout des éditions asiatiques que la Database ne connaît pas) des vrais échecs (`unmatched`),
  et l'étape `PRICES` compte les impressions de la Database couvertes (`covered`, `uncovered`),
  la mesure qui compte pour la collection. **La rareté d'un produit** (l'export ne la porte pas :
  un set qui imprime une carte à deux raretés, ce sont deux produits du même nom) est lue dans les
  impressions de la Database (`prices/rarity.rs`) : un produit pour une rareté, elle est
  **certaine** ; autant de produits que de raretés, tous avec un prix, des raretés de paliers
  distincts (Commune/Parallèle, Rare, Super à Ultimate, Collector et au-delà) et chaque prix au
  moins double du précédent, le moins cher est la rareté la plus basse — **estimée** et affichée
  comme telle ; sinon aucune. Dans un même palier, le marché ne suit pas la rareté (la Super d'une
  promotion vaut parfois plus que son Ultra). Là où rien ne la dit (sept produits de raretés
  proches dans une Rarity Collection, quatre produits pour une seule rareté connue comme le Dragon
  à Trois Cornes de RA05, les variantes tamponnées d'un Winner's Pack), **l'utilisateur la
  choisit** (`prices/choices.rs`, `price_rarity_choices`) : d'abord les raretés que la Database
  connaît pour la carte dans le set, puis toutes les autres, ses listes en oubliant (Legendary
  Modern Decks 2026 : une rareté connue, trois produits) ; seule `UNKNOWN` est refusée. Son choix passe avant celui de l'import, s'applique tout de
  suite à tous les instantanés (il est lu, pas recopié) et survit aux imports, l'identifiant d'un
  produit Cardmarket ne changeant pas ; la même rareté devinée par l'import sur un autre produit de
  la carte est alors oubliée. **Les impressions suivent** (depuis 1.5.5) : un produit d'une rareté
  dit que la carte existe à cette rareté, donc les impressions de la carte dans le set sont
  corrigées comme le ferait « Corriger les impressions » (`database/corrections.rs`). Une rareté
  choisie que la Database ne liste pas est ajoutée (au numéro de l'impression que le produit
  représentait) et **remplace** la rareté que le produit représentait jusque-là si aucun autre
  produit ne la représente (BLGG : l'Ultra Rare est une Overframe Ultra Rare) ; une rareté ajoutée
  par l'utilisateur qu'aucun produit ne représente plus est retirée (choix changé, rendu à
  l'import, produit retiré). Rendre la rareté à l'import rétablit l'impression qu'elle avait
  remplacée. **Un produit qui n'est pas la carte** (une rareté que Cardmarket liste à tort),
  l'utilisateur le **retire** (`price_products_removed`) : il ne compte plus nulle part (« dès »,
  valeur de la collection, complétion des sets) et reste listé à part pour être rétabli ; les
  imports le gardent retiré. Hors journal, comme les decks : ni l'un ni l'autre ne change un
  exemplaire, seulement le prix qui le valorise. **Un code de set peut couvrir plusieurs extensions
  Cardmarket** (LOB : l'originale, ses réimpressions européennes (LDD) et (LDB), l'édition 25e
  anniversaire) : chaque import nomme les extensions rapprochées d'après leurs produits scellés,
  sans les mots d'emballage mais avec l'édition (`names::expansion_label`, table
  `cardmarket_expansions`), et les prix d'une carte se rangent par extension. Les trois fichiers
  sont lus **en place** et en flux ; chaque emplacement est vérifié avant de démarrer ; le nouvel
  instantané est écrit en **une transaction** : tant qu'il n'est pas validé, les prix précédents
  restent les prix courants. Ce qui n'est pas rapproché est compté, jamais deviné. Un export dont
  la date de création est celle du dernier instantané n'en écrit pas un second (compté
  `alreadyImported`) : Cardmarket ne publie qu'une fois par jour, et un doublon pousserait un
  instantané plus ancien hors des 12 gardés.

- **Impressions corrigées par l'utilisateur** (`database/corrections.rs`, `printing_corrections`) :
  quand YGOPRODeck oublie une impression (Pacte Artmage -Éveil-, Commune dans DUAD) ou en liste une
  qui n'existe pas, l'utilisateur l'ajoute (`ADD`) ou la retire (`REMOVE`) depuis la carte de la
  Database. La correction s'applique tout de suite à `set_cards`, que tout le reste lit (sets,
  complétion, rapprochement des prix, photo). **Les imports la gardent** : `insert_printings` ne
  réinsère jamais une impression retirée et remet les impressions ajoutées du set après chaque
  écriture, import forcé compris (qui les aurait effacées). Le numéro est normalisé comme à l'import
  (`DUAD-FR022`, `FR022` → `022`) ; le set doit exister ; `UNKNOWN` est refusée ; ajouter une
  impression déjà là est refusé (`number` `taken`). Défaire est l'action inverse : retirer une
  impression ajoutée l'oublie, ajouter une impression retirée la rétablit. Pas de clé étrangère :
  une correction restaurée avant que la Database ait le set ou la carte attend l'import qui les
  apporte. Hors journal, comme les raretés choisies.

- **Sauvegarde automatique** : l'état (dossier, empreinte, dernière réussite, dernier échec) est
  rangé dans `settings` sous la clé `backup`, hors journal. Un dossier refusé au choix s'il
  n'existe pas (VALIDATION `backupDir` `not_a_directory`) ; s'il disparaît ensuite (disque
  débranché), l'échec est noté une fois et chaque tour réessaie ; la réussite suivante l'efface. Le
  nettoyage ne supprime que les noms `ygo-collection-AAAA-MM-JJ.csv` : le reste du dossier n'est
  jamais touché. À côté du CSV, `ygo-corrections.json` (`corrections_file.rs`, toujours le
  dernier) porte les corrections de l'utilisateur, absentes du CSV : impressions corrigées et
  raretés choisies des produits Cardmarket ; l'empreinte couvre les deux fichiers, une correction
  déclenche donc une sauvegarde. « Restaurer les corrections » le relit en **fusionnant** (chaque
  correction du fichier remplace celle de la même impression ou du même produit, les autres
  restent). Désactiver laisse les fichiers en place. Le fil n'est lancé que par le shell
  (`Core::start_backups`) : tests et `ygo-cli` n'écrivent jamais hors de leur dossier.

- **Thèmes** : le cœur stocke le choix de l'utilisateur — un nom, quatre couleurs (`#RRGGBB`),
  d'éventuelles retouches par token et par mode — jamais la palette dérivée : le front la recalcule
  à chaque chargement (`app/src/theme/derive.ts`), si bien qu'une amélioration de la dérivation
  profite aux thèmes existants. Les deux thèmes fournis se modifient (un enregistrement sous leur
  id), se suppriment et se rétablissent tels que livrés ; tant que leurs couleurs n'ont pas changé,
  le front les dessine avec leur palette exacte de `tokens.json`. Noms uniques sans tenir compte de
  la casse ; les noms des thèmes fournis leur restent réservés, même renommés ou supprimés, pour
  qu'un rétablissement ne crée jamais de doublon. Le dernier thème ne se supprime pas ; supprimer
  le thème actif passe au premier thème restant dans la même transaction. Les thèmes ne passent
  pas par le journal de la collection.

## 7. Événements et protocole

- `import-job-updated` : `ImportJob` complet, émis à chaque changement d'étape et au plus toutes
  les 250 ms pendant une étape. `list_import_jobs` donne l'état initial au montage.
- `update-progress` : progression du téléchargement d'une mise à jour.
- Pas d'événement de collection : le front invalide stats, liste, historique et possession après
  ses propres modifications (une seule fenêtre).
- `ygo://localhost/{passcode}` (`http://ygo.localhost/{passcode}` sous Windows) : fichier du cache ;
  absent → téléchargement (délai 15 s, 5 Mo max, écriture atomique) puis réponse ; échec → 404
  vide, le front affiche le repli de `CardThumb`. Au plus 4 téléchargements à la fois.

## 8. Interface

- **Accès au cœur** : `CoreApi` (typé par `bindings.ts`) fourni par contexte ; deux
  implémentations, `createTauriCore` (la vraie) et `createFakeCore` (en mémoire, avec scénarios).
- **Filtres** : appliqués dès qu'ils changent, sans bouton « Appliquer » ; tout l'état d'un écran
  est dans les paramètres de la route.
- **Tri multiple** : rang 1, 2… depuis le menu de tri ou Maj+clic sur un en-tête.
- **Formulaire** : « Ajouter » ferme, « Ajouter et continuer » garde le preset pour la carte
  suivante ; prix rapides fixes (0,10 → 10 €) et « Utiliser ce prix » quand un prix du marché
  existe. Le set accepte un code libre : la Database peut être incomplète.

Le détail visuel et les règles de style sont dans `DESIGN.md`.

## 9. Distribution

NSIS `currentUser`, WebView2 en bootstrapper. `scripts/release.ps1` : `npm run check` →
`cargo test` → `tauri build` → `latest.json` + `.sig` → `gh release create` sur
`Amot98/ygo-collection-manager`. La clé privée de signature des mises à jour vit hors du dépôt
(`~/.tauri/ygo-updater.key`) ; sa clé publique est dans `tauri.conf.json`.
