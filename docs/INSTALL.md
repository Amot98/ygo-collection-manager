# Installer ygo

ygo est un gestionnaire de collection Yu-Gi-Oh! pour Windows 10 et 11. Tout reste sur votre
ordinateur ; il n'y a pas de compte à créer.

## 1. Télécharger

Sur la [page des releases](https://github.com/Amot98/ygo-collection-manager/releases/latest),
téléchargez **`ygo_<version>_x64-setup.exe`** (environ 4 Mo).

Pour essayer sans installer : `ygo_<version>_x64-portable.zip`, à décompresser, puis lancer
`ygo.exe`. La version portable ne se met pas à jour toute seule.

## 2. Installer

Double-cliquez sur le fichier. Pas besoin d'être administrateur : ygo s'installe pour vous seul,
avec un raccourci dans le menu Démarrer et sur le bureau.

**Windows peut afficher « Windows a protégé votre ordinateur »** (SmartScreen). C'est normal :
l'installeur n'est pas signé par un certificat payant. Cliquez sur **Informations
complémentaires**, puis sur **Exécuter quand même**.

Si WebView2 manque (rare sur Windows 10/11), l'installeur le télécharge.

## 3. Premier lancement

L'accueil propose d'**importer la Database** des cartes : quelques minutes, une seule fois, avec
une connexion internet. Les cartes et illustrations viennent de YGOPRODeck, les traductions de
YAML Yugi ; rien de tout cela n'est livré dans l'installeur.

Les prix viennent des trois fichiers que Cardmarket publie chaque jour : dans Paramètres › Données,
« Télécharger et importer les prix » les télécharge (≈ 30 Mo) et les importe. Des fichiers déjà
téléchargés s'importent aussi, sous « Depuis des fichiers déjà téléchargés ».

## Vos données

Tout est dans le dossier **`.ygo`** de votre dossier utilisateur (`C:\Users\<vous>\.ygo`) :
collection, Database, illustrations, journal. **Désinstaller ygo ne supprime pas ce dossier.**
Pour sauvegarder votre collection : Paramètres › Collection › Exporter en CSV.

## Mises à jour

Au démarrage, ygo vérifie s'il existe une nouvelle version et l'annonce ; elle ne s'installe que si
vous cliquez sur **Mettre à jour** (vos données restent en place). Cela se désactive dans
Paramètres › Préférences.

## Désinstaller

Paramètres Windows › Applications › ygo › Désinstaller. Le dossier `.ygo` reste ; supprimez-le à la
main si vous voulez tout effacer.
