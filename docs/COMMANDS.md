# ygo — Contrat interface ↔ cœur

La source exacte est `app/src/bindings.ts`, généré depuis Rust ; ce document en donne le sens.
Chaque commande est une fonction Rust `#[tauri::command]` exportée par `tauri-specta`. Les noms de
champs sont en `camelCase` côté TypeScript.

## 1. Conventions

- **Résultat** : `Result<T, AppError>`. `AppError = { code: ErrorCode, message: string, fields?:
  FieldError[] }`, `FieldError = { path: string, code: string, line?: number, value?: string }` —
  `value` porte la valeur fautive (`SHINY`) ou, pour `CONFLICT_PRINTING`, l'id de la ligne en
  conflit. Le front affiche `t("errors." + code, params)` ; `message` (anglais) est le repli et va
  dans les logs.
- **Codes** : `VALIDATION`, `NOT_FOUND`, `CONFLICT_PRINTING`, `STALE_VERSION`, `NOTHING_TO_UNDO`,
  `NOTHING_TO_REDO`, `IMPORT_RUNNING`, `IMPORT_NOT_CANCELLABLE`, `CSV_EMPTY`, `CSV_MISSING_COLUMNS`,
  `CSV_INVALID_ROWS`, `CSV_ENCODING`, `PRICE_FILE_WRONG_KIND`, `PRICE_FILE_UNREADABLE`, `SETTINGS_FILE_INVALID`, `CORRECTIONS_FILE_INVALID`,
  `UPSTREAM_UNAVAILABLE`, `UPSTREAM_NOT_FOUND`, `FILE_IO`, `DATABASE_TOO_NEW`, `UPDATE_FAILED`,
  `PHOTO_UNREADABLE`, `OCR_UNAVAILABLE`, `DECK_SHEET_UNKNOWN`, `INTERNAL`. Ajouter un code casse le test i18n du front tant qu'il n'est pas traduit.
- **Validation** : stricte, pagination et `limit` compris. Une entrée invalide est refusée en
  `VALIDATION`, jamais corrigée en silence. Une liste vide rend `[]`, une ressource unitaire absente
  `NOT_FOUND`.
- **Identifiants** : lignes, changements, filtres, tâches = UUID en chaîne ; cartes = `passcode`
  (entier positif, non vérifié contre la Database, qui peut être absent ou en retard) ; sets = code
  en majuscules.
- **Montants** : centimes entiers (`priceCents`, `trendCents`…).
- **Dates** : ISO-8601 UTC.
- **Langue des cartes** : paramètre `lang: CardLanguage` (`en fr de it es pt`) des commandes 🌐.
- **Pagination** : `page` ≥ 0, `pageSize` 1–100. Réponse `Page<T> = { items, totalCount, page,
  pageSize, totalPages }`.
- **Tri** : `sort: { field, direction: "asc"|"desc" }[]` ; vide → pertinence si `q`, sinon nom
  croissant ; absents en dernier ; départage final stable.
- **Texte** : règles de `ARCHITECTURE.md` §6 (passcode d'abord, préfixes, `OR` / `|`, `"mots dans
  l'ordre"`, `-exclu`, `"nom exact"` pour une requête entièrement entre guillemets, un guillemet du nom doublé :
  `"""Armes Nobles Inferno - Durendal"""`).
- **Concurrence** : `update_card` exige la `version` lue ; écart → `STALE_VERSION`.

## 2. Commandes

### Application

| Commande | Entrée | Sortie |
|---|---|---|
| `get_app_info` | — | `{ version, dataDir, firstLaunch, integrityOk }` |
| `open_data_dir` | — | — (ouvre `~/.ygo` dans l'explorateur) |
| `get_settings` | — | `Settings { uiLanguage, cardLanguage, theme, mode, formPreset?, welcomeSeen, checkUpdates, backupDir?, scanDir?, statsCharts, genesysCap, priceAlertPercent, deckSheetPlayer? }` (`deckSheetPlayer` : le joueur de la dernière feuille de deck, `{ firstName, lastName, playerId, country }`, D25 ; `genesysCap` : plafond de la vérification Genesys des decks, 100 par défaut ; `priceAlertPercent` : seuil des variations de prix signalées, 10 par défaut) — `statsCharts = { rarity, language, condition, set, archetype }`, chacun `"bars" \| "columns" \| "pie"` (`"bars"` quand absent) |
| `update_settings` | `Partial<Settings>` | `Settings` ; `theme` doit être un thème fourni (`darkMagician`, `blueEyes`) ou l'id d'un thème personnalisé existant, sinon VALIDATION (`theme`, `unknown_value`) ; `backupDir` doit être un dossier existant (chemin absolu), sinon VALIDATION (`backupDir`, `not_a_directory`) ; `null` désactive la sauvegarde ; `scanDir` de même (`scanDir`, `not_a_directory`), `null` arrête la surveillance, un dossier choisi repart de ses photos suivantes (D22) ; `statsCharts` remplace les cinq graphiques d'un coup (une statistique omise redevient `"bars"`) ; `genesysCap` 0–10 000, sinon VALIDATION (`genesysCap`, `max`) ; `priceAlertPercent` 1–1 000, sinon VALIDATION (`priceAlertPercent`, `min` ou `max`) ; `deckSheetPlayer: null` l'oublie |
| `get_backup_status` | — | `BackupStatus { dir?, lastBackupAt?, rows?, failedAt? }` — la dernière réussite et le dernier échec **dans le dossier choisi** (tout à `null` si aucun) |
| `backup_now` | — | `BackupStatus` ; écrit `ygo-collection.csv`, la copie du jour et `ygo-corrections.json` même sans changement ; VALIDATION (`backupDir`, `required`) sans dossier ; FILE_IO si le dossier est introuvable ou protégé (l'échec est aussi noté dans le statut) |
| `export_settings` | `{ path }` | `{ themes, savedFilters }` ; écrit un JSON `{ format: "ygo-settings", version: 1, appVersion, exportedAt, preferences: { uiLanguage, cardLanguage, mode, theme, checkUpdates, backupDir, statsCharts, genesysCap, priceAlertPercent }, themes: ThemeLibrary, savedFilters: [{ scope, name, state, createdAt }] }` (`backupDir: null` : sauvegarde désactivée ; `state` en JSON, pas en texte) ; FILE_IO |
| `import_settings` | `{ path }` | `{ settings, themes, savedFilters, backupDirMissing? }` ; **remplace** dans une transaction ces préférences (le preset du formulaire et l'accueil restent), la bibliothèque de thèmes et tous les filtres enregistrés ; un thème actif absent → le premier thème disponible ; un fichier sans `statsCharts` (écrit avant 1.4.0) remet chaque statistique en barres ; un `backupDir` qui n'existe pas sur cet ordinateur désactive la sauvegarde et revient dans `backupDirMissing`. Rien ne change si le fichier est refusé : SETTINGS_FILE_INVALID (pas du JSON ; `format` `invalid` ; `version` `too_new` ; `preferences` `invalid` ; `themes.themes[i].<champ>` comme `create_theme`, `id` `invalid`/`taken` ; `themes.removedBuiltins[i]` `unknown_value` ; `savedFilters[i].name` `required`/`max_length`/`taken`, `.state` `max_length` ; `themes` `last_theme`), FILE_IO
| `import_corrections` | `{ path }` | `{ printings, priceRarities, removedProducts, skipped }` ; lit un `ygo-corrections.json` (`{ format: "ygo-corrections", version: 1, printings: [{ setCode, passcode, number, rarity, action: "ADD"\|"REMOVE", correctedAt, name? }], priceRarities: [{ idProduct, rarity, chosenAt }], removedProducts: [{ idProduct, removedAt }] }`, `removedProducts` depuis 1.5.5) et le **fusionne** en une transaction : chaque correction remplace celle de la même impression ou du même produit, les autres restent ; une ligne qui ne nomme pas d'impression valide ou de rareté (`UNKNOWN`) est ignorée et comptée dans `skipped`. CORRECTIONS_FILE_INVALID (pas du JSON ; `format` `invalid` ; `version` `too_new` ; `printings` `invalid`), FILE_IO |
| `list_themes` | — | `ThemeLibrary { themes: CustomTheme[], removedBuiltins: string[] }` — `CustomTheme { id, name, seeds: { primary, secondary, accent, neutral }, overrides: { dark, light }, createdAt, updatedAt }`, par date de création : les thèmes de l'utilisateur (id UUID) et les thèmes fournis qu'il a modifiés (leur id) ; `removedBuiltins` : les thèmes fournis supprimés |
| `create_theme` | `{ theme: { name, seeds, overrides? } }` | `CustomTheme` ; VALIDATION : `name` `required` / `max_length` (32 après trim) / `taken` (même nom sans tenir compte de la casse ; les noms des thèmes fournis, dans les deux langues, restent réservés à chacun d'eux), `seeds.<x>` `invalid` (pas `#RRGGBB`), `overrides.<mode>.<token>` `unknown_value` (pas un des 20 tokens du thème) ou `invalid` |
| `update_theme` | `{ id, theme }` | `CustomTheme` (mêmes validations, son propre nom n'est pas un doublon) ; un thème fourni modifié pour la première fois reçoit son enregistrement ; NOT_FOUND (thème inconnu ou supprimé) |
| `delete_theme` | `{ id }` | l'enregistrement supprimé, ou `null` pour un thème fourni jamais modifié (pour « Annuler ») ; thèmes fournis compris ; si c'était le thème actif, les préférences passent au premier thème restant dans la même transaction ; NOT_FOUND ; VALIDATION `id` `last_theme` pour le dernier thème |
| `restore_theme` | `{ theme: CustomTheme }` | `CustomTheme` remis tel quel (id et dates ; un thème fourni redevient listé) ; VALIDATION `id` `taken` s'il est déjà là |
| `reset_builtin_theme` | `{ id }` | — ; un thème fourni tel que livré : de nouveau listé, ses modifications effacées ; NOT_FOUND si ce n'est pas un thème fourni |
| `check_update` | — | `AvailableUpdate { version, currentVersion, date?, notes? }` ou `null` ; erreur `UPDATE_FAILED` |
| `install_update` | — | ne revient pas : télécharge, vérifie la signature, lance l'installeur qui ferme et relance ygo ; progression par `update-progress` ; erreur `UPDATE_FAILED` |

### Collection

| Commande | Entrée | Sortie | Erreurs |
|---|---|---|---|
| `get_collection_summary` | — | `{ createdAt, updatedAt, totalCards, rows, declaredValueCents, estimatedValueCents, pricedRows, pricesUpdatedAt? }` | |
| `get_collection_value_history` | `q?, ask?, filters: CollectionFilters` | `{ at, estimatedValueCents, pricedRows }[]`, un par instantané gardé, le plus ancien export d'abord (D15) ; vide sans import de prix ou quand le texte ne peut rien trouver | |
| `get_set_completion` | `q?, ask?, filters: CollectionFilters` | `{ code, name, releaseDate?, total, owned, missingCostCents, missingUnpriced }[]`, les sets les plus avancés d'abord (D16) ; vide quand le texte ne peut rien trouver | |
| `get_collection_breakdown` | `q?, ask?, filters: CollectionFilters` | `{ total: Tally, rarities: { rarity, …Tally }[], languages: { language, …Tally }[], conditions: { condition, …Tally }[], sets: { code, name?, …Tally }[], archetypes: { archetype?, …Tally }[] }` avec `Tally = { copies, rows, valueCents }` (D18) ; listes vides quand rien ne correspond | |
| `search_collection` | `{ q?, ask?, page, pageSize, sort: Sort<CollectionSortField>[], filters: CollectionFilters }` — `ask` : la demande de l'assistant de recherche (D26), à part de `q`, qui reste une recherche de nom | `Page<CollectionRow> & { totalCards, declaredValueCents, estimatedValueCents, reading? }` — `reading` : comment la demande a été lue (`SearchReading` : `parts`, `elsewhere`, `unread`, `name`, `together` ; chaque partie avec `text`, `filter`, `onlyFilter`, `asName`, `without`), absente sans demande — `CollectionRow` = `CollectionCard` + `market?: { trendCents, avg30Cents, exactMatch, updatedAt }` (le produit de la rareté de la ligne, sinon l'impression de base) + `kind?: { frame, cardType?, subtypes }` (absent quand la Database ne connaît pas le passcode) | VALIDATION |
| `add_card` | `UpsertCard` | `{ id, merged: boolean, quantity }` (le toast peut dire « quantité portée à 3 ») | VALIDATION |
| `add_cards` | `UpsertCard[]` (1–500) | `{ ids: string[], merged: number }` | VALIDATION (`cards[2].priceCents`) |
| `update_card` | `{ id, expectedVersion, card: UpsertCard }` | `CollectionCard` | NOT_FOUND, CONFLICT_PRINTING (`fields[0].value` = id en conflit), STALE_VERSION, VALIDATION |
| `bulk_update_cards` | `{ ids (1–500), comment: Patch<string>, archetype: Patch<string>, priceCents: Patch<number> }` | `{ affected, missing: string[] }` | VALIDATION |
| `delete_card` | `{ id }` | — | NOT_FOUND |
| `delete_cards` | `{ ids (1–500) }` | `{ affected, missing: string[] }` | VALIDATION |
| `get_ownership` | `{ passcodes (1–500) }` | `CardOwnership[]` (ordre demandé, `totalQuantity: 0` si absente) | VALIDATION |
| `list_collection_archetypes` | — | `string[]` | |
| `list_collection_sets` | — | `{ code, name? }[]` | |
| `import_collection_csv` | `{ path, mode: "merge"\|"replace" }` | `{ rows, copies, changeId }` | CSV_EMPTY, CSV_MISSING_COLUMNS (`params.columns`), CSV_INVALID_ROWS (`fields[]` avec `line`, 5 max + `params.more`), FILE_IO |
| `export_collection_csv` | `{ path }` | `{ rows }` | FILE_IO |
| `recognize_card_photo` 🌐 | `{ path, lang }` | `{ cards: PhotoCard[], firstEdition }` : les cartes que la photo peut montrer, la plus probable d'abord (3 au plus, vide si aucune) ; `PhotoCard = { passcode, name (dans lang), foundBy: "CODE"\|"NAME"\|"PASSCODE", language?, set?, number? }` (D21). N'écrit rien ; quelques secondes au plus | PHOTO_UNREADABLE (fichier absent, pas une image, HEIC sans son extension Windows), OCR_UNAVAILABLE (hors Windows, ou aucune langue de reconnaissance installée) |
| `get_scan_inbox` | — | `{ dir?, suggestedDir?, photos: ScanPhoto[] }` : le dossier de numérisation (ou, sans dossier, le dossier Caméra du téléphone relié à proposer) et les photos qui attendent, les plus anciennes d'abord ; `ScanPhoto = { name, path, detectedAt, status: "READING"\|"RECOGNIZED"\|"FAILED", recognition?: PhotoRecognition, error?: ErrorCode }` (D22) | |
| `settle_scan_photo` | `{ name }` | — ; la photo quitte « Photos à valider » pour de bon (ajoutée ou ignorée) | NOT_FOUND (pas de dossier, ou photo qui n'attend pas) |
| `retry_scan_photo` | `{ name }` | — ; la photo sera relue au prochain passage | NOT_FOUND |

```ts
type CollectionCard = UpsertCard & { id; version; createdAt; updatedAt }
type UpsertCard = { passcode; name; language: Language; quantity; set; rarity: CollectionRarity;
  firstEdition: boolean; condition: Condition; archetype?: string; priceCents; comment?: string }
type CollectionFilters = { set?: string[]; archetype?: string[]; rarity?: CollectionRarity[];
  language?: Language[]; condition?: Condition[]; firstEdition?: boolean; comment?: string;
  minPriceCents?; maxPriceCents?; minQuantity?; maxQuantity? }
type CollectionSortField = "NAME" | "SET" | "ARCHETYPE" | "RARITY" | "LANGUAGE" | "CONDITION"
  | "FIRST_EDITION" | "PRICE" | "QUANTITY" | "UPDATED"
type Patch<T> = { op: "keep" } | { op: "set", value: T } | { op: "clear" }   // "clear" refusé pour priceCents
type CardOwnership = { passcode; totalQuantity; copies: CollectionCard[] }
```

`mode: "merge"` additionne les quantités aux lignes existantes ; `mode: "replace"` supprime toutes
les lignes puis importe. Dans les deux cas, **un seul** changement annulable de type `IMPORT`.

### Filtres enregistrés

| Commande | Entrée | Sortie |
|---|---|---|
| `list_saved_filters` | `{ scope: "COLLECTION"\|"DATABASE" }` | `SavedFilter[]` |
| `save_filter` | `{ scope, name (1–60, trim), state: unknown }` | `SavedFilter` (remplace un filtre du même nom) |
| `delete_saved_filter` | `{ id }` | `SavedFilter` (supprimé, pour l'action Annuler du toast) |

`state` est opaque pour le cœur (JSON ≤ 8 Ko) : c'est l'objet de recherche validé du routeur.

### Historique

| Commande | Entrée | Sortie | Erreurs |
|---|---|---|---|
| `get_history` | `{ limit (1–100) }` | `{ changes: Change[], canUndo, canRedo }` | |
| `undo` / `redo` | — | `{ affected, history }` | NOTHING_TO_UNDO / NOTHING_TO_REDO |
| `rewind_to` | `{ changeId }` | `{ affected, history }` | NOT_FOUND |
| `revert_change` | `{ changeId }` | `{ affected, history }` | NOT_FOUND, CONFLICT_PRINTING (une autre ligne a pris l'impression à remettre ; `fields[0].value` = son id) |

`Change = { id, kind: ChangeKind, cardCount, names: string[] /* noms distincts des
cartes touchées, 3 au plus */, nameCount /* noms distincts en tout */, source? /* fichier
CSV */, fields?: string[] /* champs modifiés, UPDATE et BULK_UPDATE */, undone, createdAt }`.

### Database 🌐

| Commande | Entrée | Sortie |
|---|---|---|
| `search_database` | `{ q?, ask?, lang, page, pageSize, sort: Sort<DatabaseSortField>[], filters: DatabaseFilters }` — `ask` : la demande de l'assistant de recherche (D26) ; un code de set qu'elle nomme est le set de la recherche (ses impressions) quand le filtre de set est vide | `Page<DatabaseItem> & { reading? }` (comme `search_collection`) |
| `autocomplete_cards` | `q, lang, limit (1–20)` | `CardSuggestion[]` |
| `get_card` | `passcode, lang` | `CardDetail { card, printings (récentes d'abord, corrections appliquées), removedPrintings, ownership }` — `CardPrinting { set, setName, releaseDate?, number, rarity, added }` (`added` : ajoutée par l'utilisateur) ; `removedPrintings` : celles qu'il a retirées |
| `add_printing` | `printing: { passcode, setCode, number, rarity }` | `null` — ajoute une impression que YGOPRODeck ne liste pas, ou rétablit une impression retirée ; gardée par les imports. `number` : `022` ou le code imprimé (`DUAD-FR022`). NOT_FOUND (`passcode` `unknown`) ; VALIDATION : `setCode` `required`/`invalid`/`unknown_value`, `number` `required`/`invalid`/`taken` (déjà là), `rarity` `unknown_value` (`UNKNOWN`) |
| `remove_printing` | `printing: { passcode, setCode, number, rarity }` | `null` — retire une impression : ajoutée par l'utilisateur, elle est oubliée ; listée par YGOPRODeck, les imports ne la remettent plus. NOT_FOUND (`number` `unknown`) si la carte ne l'a pas ; mêmes VALIDATION qu'`add_printing` |
| `list_sets` | — | `SetSummary[] { code, name, totalCards, releaseDate? }` |
| `list_database_archetypes` | — | `string[]` |
| `get_database_status` | — | `{ sets, cards, lastFullImportAt?, lastFullImportDurationMs?, genesysImportedAt?, genesysCards }` (`genesysImportedAt` absent : liste Genesys jamais importée) |

```ts
type DatabaseFilters = { set?: string; rarity?: DatabaseRarity[]; ownership?: "any"|"owned"|"missing";
  limit?: (0|1|2)[]; frame?: Frame[]; attribute?: Attribute[]; type?: Type[]; subtype?: Subtype[];
  archetype?: string[]; extra?: boolean; minLevel?; maxLevel?; minAtk?; maxAtk?; minDef?; maxDef? }  // type → cardType
type DatabaseItem = { card: Card; printingsCount; owned /* du set seulement avec le filtre set */;
  printing?: { set, number, rarities: DatabaseRarity[] } /* avec le filtre set : une ligne par numéro */
  price?: PrintingPrice /* base du set avec le filtre set, sinon la moins chère (« dès X € ») */ }
type Card = { passcode; name; description; pendulumText?; frame; attribute?; type; subtypes;
  level?; atk?; def?; limit: 0|1|2|3; extra; pendulum /* Pendule, quel que soit le cadre */;
  archetype?; genesysPoints /* 0 hors liste */ }          // textes localisés
type CardSuggestion = { passcode; name; frame; attribute?; type; printingsCount; owned }
```

`rarity` ne s'applique qu'avec `set` ; sans `set`, il est refusé en `VALIDATION` plutôt
qu'ignoré. `ownership` compte les exemplaires du set avec `set`, de toutes les impressions sans.

### Decks

| Commande | Entrée | Sortie | Erreurs |
|---|---|---|---|
| `list_decks` | — | `DeckSummary[]`, modifiés le plus récemment d'abord | |
| `get_deck` | `id` | `Deck { id, name, cover?, main, extra, side, handGroups, createdAt, updatedAt }` (passcodes, un par exemplaire, dans l'ordre d'affichage ; `cover` : la carte qui illustre le deck ; `handGroups` : les groupes de la main de départ, dans l'ordre) | NOT_FOUND |
| `create_deck` | `{ deck: DeckInput }` | `Deck` | VALIDATION |
| `update_deck` | `{ id, deck: DeckInput }` | `Deck` (remplace nom, listes et groupes de la main de départ) | VALIDATION, NOT_FOUND |
| `duplicate_deck` | `{ id, name }` | `Deck`, nouvel id, nommé par le front (« Copie de … ») | NOT_FOUND |
| `delete_deck` | `{ id }` | — ; « Annuler » recrée le deck par `create_deck` (nouvel id) | NOT_FOUND |
| `read_deck_file` | `path` | le texte du fichier (`.ydk`, liste) ; 1 Mo au plus, sinon VALIDATION (`path`, `too_large`) ; FILE_IO (absent, pas en UTF-8) | VALIDATION, FILE_IO |
| `write_deck_file` | `{ path, text }` | — ; écrit un export | VALIDATION, FILE_IO |
| `write_deck_sheet` 🌐 | `{ sheet: DeckSheetInput, path }` | — ; écrit la feuille de deck de Konami remplie (D25), téléchargée la première fois dans `sheets/`. Refusé avant tout téléchargement : VALIDATION `player.firstName`/`player.lastName`/`player.country`/`event` `too_long` (64), `player.playerId` `invalid` (chiffres, 10 au plus), `date` `invalid`, `main`/`extra`/`side` `too_many`, `main[i]`… `unknown_card`, `monsters`/`spells`/`traps`/`extra`/`side` `too_many_lines` (`value` : les lignes de la feuille) | VALIDATION, UPSTREAM_UNAVAILABLE (feuille pas encore téléchargée, réseau absent), DECK_SHEET_UNKNOWN (Konami a changé sa feuille), FILE_IO |
| `get_deck_cards` 🌐 | `passcodes (≤ 500), lang` | `DeckCard[] { card: Card, owned, priceCents? }`, chacun une fois, dans l'ordre demandé ; inconnus omis. `owned` : toutes impressions ; `priceCents` : tendance la plus basse | VALIDATION |

```ts
type DeckSheetInput = { language: "fr" | "en" /* la feuille, et la langue des noms */;
  player: { firstName; lastName; playerId; country /* chacun peut être vide */ };
  event?: string /* feuille anglaise */; date?: "YYYY-MM-DD" | null /* feuille anglaise */;
  main: number[]; extra: number[]; side: number[] }
type DeckInput = { name /* 1–64 après trim, doublons permis */; cover?: number /* une carte du deck */;
  main: number[]; extra: number[]; side: number[];
  handGroups?: HandGroup[] /* 4 au plus ; absent : aucun ; VALIDATION handGroups too_many */ }
type HandGroup = { name /* 0–40 après trim ; vide : « Groupe n » */; bound: "atLeast" | "exactly" | "atMost";
  count /* au moins, strictement : 1–3, au plus : 0–3, sinon handGroups[i].count invalid */;
  cards: number[] /* cartes du Main deck (not_in_main), une fois par groupe (duplicate) ;
  plusieurs groupes peuvent partager une carte */ }
type DeckSummary = { id; name; createdAt; updatedAt; counts: { main, extra, side };
  issues: DeckIssue[] /* vide : deck valide (format Avancé) */;
  coverPasscode? /* la couverture choisie, sinon la 1re carte */; secondPasscode? /* 1re autre carte, Extra d'abord */;
  owned: { owned, total } /* attribution Main → Extra → Side */; valueCents? /* sans prix : absent */;
  genesysPoints? /* liste jamais importée : absent */; genesysForbidden /* exemplaires Lien et Pendule */ }
type DeckIssue = { kind: "mainTooSmall", count, min } | { kind: "mainTooLarge" | "extraTooLarge" | "sideTooLarge", count, max }
  | { kind: "banned" | "extraInMain" | "mainInExtra" | "unknownCard", passcode } | { kind: "tooManyCopies", passcode, count, max }
```

Le cœur ne refuse que la structure (VALIDATION) : `name` `required`/`too_long` ; `main`, `extra`,
`side` `too_many` au-delà de 60 / 15 / 15 (`value` = le maximum) ; `main[i]`… `unknown_card` pour un
passcode absent de la Database (`value` = le passcode), `not_playable` pour un jeton ou une carte
Compétence, qui ne vont jamais dans un deck ; `cover` `not_in_deck` pour une couverture qui n'est pas
une carte du deck. Les règles du jeu (40 cartes, 3
exemplaires, banlist, Extra) ne bloquent jamais l'enregistrement : elles remplissent `issues`.
Les decks ne passent pas par le journal (`get_history`).

### Liste de souhaits

| Commande | Entrée | Sortie | Erreurs |
|---|---|---|---|
| `list_wants` | `lang` | `Want[]`, par nom (`fold`) puis set et rareté | |
| `add_wants` | `wants: WantInput[]` (1–500) | `AddedWants { ids, merged }` : l'id de chaque entrée, dans l'ordre ; `merged` compte les cibles déjà voulues (quantité portée à la plus grande, maximum remplacé s'il est donné) | VALIDATION (`wants[i].…`, `wants` `size`) ; rien n'est ajouté si une entrée est refusée |
| `update_want` | `{ id, want: WantInput }` | — | VALIDATION, dont `setCode` `taken` (`value` = l'id du souhait qui a déjà cette cible), NOT_FOUND |
| `delete_wants` | `ids` (1–500) | `WantInput[]` supprimés, dans l'ordre (ids inconnus ignorés) : « Annuler » les rajoute par `add_wants` | VALIDATION |

```ts
type WantInput = { passcode /* une carte de la Database : unknown_card */; setCode?: string /* 1–8 après trim, en majuscules */;
  rarity?: CollectionRarity; quantity /* 1–99 : min / max */; maxPriceCents?: number /* ≤ 100 000 000 */ }
type Want = { id; passcode; name /* dans lang */; englishName /* pour Cardmarket */; frame?; setCode?; setName?;
  expansionName? /* nom Cardmarket de l'extension du produit coté, si un set est visé */; rarity?; quantity; maxPriceCents?;
  price?: { idProduct; setCode; trendCents; previousTrendCents?; updatedAt } /* produit le moins cher qui correspond à la cible */;
  below /* price ≤ max */; newlyBelow /* et au-dessus dans l'instantané précédent */; owned /* exemplaires de la cible possédés */;
  createdAt; updatedAt }
```

La liste de souhaits ne passe pas par le journal.

### Prix

| Commande | Entrée | Sortie |
|---|---|---|
| `get_card_prices` | `passcode` | `PrintingPrice[]`, set le plus récent d'abord, puis par extension Cardmarket (la plus ancienne d'abord), impression de base d'abord ; chacun avec `history: { at, trendCents }[]` sur les instantanés gardés (D11) |
| `get_best_prices` | `passcodes (1–500), setCode?` | `PrintingPrice[]` dans l'ordre demandé : impression de base dans le set, sinon la moins chère |
| `choose_price_rarity` | `idProduct, rarity?` | `null` — la rareté d'un produit du dernier instantané, choisie par l'utilisateur ; absente : rendue à l'import. NOT_FOUND (`idProduct` `unknown`) si le produit n'a pas de prix, VALIDATION (`rarity` `unknown_value`) pour `UNKNOWN` ; toute autre rareté est acceptée, même absente des listes de la Database. Les impressions de la carte dans le set suivent (ARCHITECTURE, « Rapprochement des prix ») : une rareté absente est ajoutée et remplace celle que le produit représentait si plus aucun produit ne la représente ; une rareté ajoutée qu'aucun produit ne représente plus est retirée |
| `remove_price_product` | `idProduct` | `null` — retire des prix un produit du dernier instantané qui n'est pas la carte : il ne compte plus nulle part, `get_card_prices` le rend avec `removed: true`. Une rareté ajoutée par l'utilisateur qu'il était le seul à représenter est retirée des impressions. Le retirer de nouveau ne change rien. NOT_FOUND (`idProduct` `unknown`) si le produit n'a pas de prix |
| `restore_price_product` | `idProduct` | `null` — rend aux prix un produit retiré ; un produit non retiré reste tel quel |
| `get_price_moves` | `lang` | `PriceMoves { percent, previousAt?, latestAt?, moves: PriceMove[] }` — les impressions de la collection (carte, set, rareté ; toutes langues, états et éditions réunis) dont la tendance a bougé d'au moins `priceAlertPercent` %, à la hausse ou à la baisse, entre les deux derniers instantanés (par id) ; la plus forte variation d'abord, puis par nom. `PriceMove = { passcode, name (dans `lang`), setCode, rarity, quantity, previousCents, currentCents }`. Une impression sans prix dans l'un des deux n'y figure pas. `previousAt`/`latestAt` absents et `moves` vide tant que deux instantanés n'existent pas. Calculé à la lecture, rien n'est stocké |

`PrintingPrice = { idProduct, passcode, setCode, setName?, idExpansion, expansionName?, productName, version?, exactMatch,
rarity?, rarityEstimated, rarityChosen, removed, setRarities, avgCents?, lowCents?, trendCents?, avg1Cents?, avg7Cents?, avg30Cents?,
updatedAt, history }` — `rarity` absente quand elle ne peut pas être déduite, `rarityEstimated`
quand elle l'est d'après les prix, `rarityChosen` quand l'utilisateur l'a choisie, `removed` quand il a retiré le produit des prix ; `setRarities` :
les raretés que la Database connaît pour la carte dans ce set, proposées en premier
(ARCHITECTURE, « Prix ») ; `expansionName` : le nom de l'extension Cardmarket, lu dans ses
produits scellés, absent quand elle n'en a pas.
« Impression de base » : plus petite `version` (absente d'abord), puis plus petit `idProduct`.

### Imports

| Commande | Entrée | Sortie | Erreurs |
|---|---|---|---|
| `start_database_import` | `{ scope: ImportScope, setCode?, passcode?, force }` | `ImportJob` | VALIDATION, IMPORT_RUNNING |
| `cancel_import` | `jobId` | `ImportJob` | NOT_FOUND, IMPORT_NOT_CANCELLABLE (import de prix en train d'écrire) |
| `list_import_jobs` | `kind?: ImportKind` | `ImportJob[]` (20 dernières, récentes d'abord ; perdues au redémarrage, le dernier import complet réussi est persisté) | |
| `inspect_price_file` | `path` | `{ kind: "PRICE_GUIDE"\|"SINGLES"\|"NON_SINGLES", createdAt?, rows }` | PRICE_FILE_UNREADABLE |
| `download_prices` | — | `ImportJob` (`PRICES`, étapes `DOWNLOAD → EXPANSIONS → PRODUCTS → PRICES`) : les trois fichiers téléchargés depuis Cardmarket puis importés (D17) | IMPORT_RUNNING |
| `import_prices` | `{ priceGuidePath, singlesPath, nonSinglesPath }` | `ImportJob` (`PRICES`, interruptible jusqu'à l'écriture) | PRICE_FILE_WRONG_KIND (`fields[0].path` = emplacement, `value` = type détecté), PRICE_FILE_UNREADABLE, IMPORT_RUNNING |

`ImportJob = { id, kind, status, scope?, setCode?, passcode?, force, startedAt, finishedAt?,
durationMs?, error?, cancelRequested, stages: StageProgress[], affectedDecks: AffectedDeck[] }` ;
`AffectedDeck = { id, name, issues: DeckIssue[] }` : pour un import de la Database (sauf `GENESYS`), les decks qui ont, à sa fin (terminé, interrompu ou en échec), un problème de banlist (`banned`, `tooManyCopies`) qu'ils n'avaient pas à son début — seulement ces nouveaux problèmes ; par nom ; vide pour un import de prix ;
`StageProgress = { stage, status, startedAt?, finishedAt?, total, done, counts: Record<string, number> }`. Chaque clé de
`counts` a un libellé `data.counts.*` dans les deux langues (un test le vérifie).

### Événements

| Nom | Charge | Quand |
|---|---|---|
| `update-progress` | `{ downloaded, total? }` (octets) | pendant `install_update` — côté front : `CoreApi.onUpdateProgress` |
| `scan-inbox-updated` | — | une photo est apparue dans le dossier de numérisation ou a été lue — côté front : `CoreApi.onScanInboxUpdated` |
| `import-job-updated` | `ImportJob` | changement d'étape, de statut, et ≤ 4/s pendant une étape — côté front : `CoreApi.onImportJobUpdated` |

Le front invalide ses requêtes après ses propres modifications ; il n'y a pas d'événement
`collection-changed` tant qu'une seule fenêtre existe.

### Illustrations

Protocole `ygo://localhost/{passcode}` (`http://ygo.localhost/{passcode}` sous Windows) : le fichier
du cache, téléchargé à la demande ; 404 vide si l'image n'existe pas en amont.
