# Mise à jour du 10 décembre 2026 (2ᵉ mise à jour du jour) — events.etan237.com

Version : commit `84b95ae` (branche `main`, poussée sur GitHub).
À appliquer **sur la 1ʳᵉ mise à jour du 10 décembre déjà en ligne** (dossier `2026-12-10/`). **Aucune migration de base**, aucune nouvelle
dépendance serveur, l'API ne change pas (seul le site change). Paquet léger (≈ 2 Mo) : les musiques déjà sur
le serveur sont conservées par le script.

---

## Contenu du dossier

| Fichier | Rôle |
|---|---|
| **`eventcenter-COMPLET.zip`** | **Le seul fichier à envoyer sur o2switch** (contient tout ce qui suit) |
| `maj-o2switch.sh` | Script de mise à jour (sauvegardes, fichiers, dépendances, redémarrage, vérifications ; garde les musiques) |
| `1-site.zip` | Site compilé (sans les musiques) → `~/eventcenter-repo/dist` |
| `2-api.zip` | API compilée → `~/eventcenter-repo/server` (inchangée) |
| `3-sql.zip` | Migrations 18 à 21 (déjà appliquées : rien de nouveau) |
| `uploads.htaccess` | Seulement si les photos étaient servies par Apache (pas le cas actuellement) |
| `Invites_test_complet.csv` | Fichier de test complet de l'import (téléphones, catégories, étapes, tables par étape, doublons) |
| `SHA256SUMS.txt` | Empreintes pour vérifier que les fichiers sont arrivés intacts |

---

## 1. Ce qui change

**Détail d'une table** (onglet « Tables » : clic sur le nom ou bouton « Liste » ; onglet « Invités » : clic sur le
badge de table d'un invité) :
- liste des personnes assises (accompagnants, téléphone, présence), places / capacité, présents ;
- recherche (nom, téléphone), tri A → Z / Z → A ;
- sélection multiple : **Retirer de la table**, **Transférer vers…** une autre table (non conviés à l'étape
  d'arrivée laissés en place, capacité signalée, jamais assis à deux tables de la même étape), **Supprimer**
  (définitivement, avec confirmation) ;
- **Ajouter des invités** : parmi ceux conviés à l'étape de la table et pas encore placés.

**Import : colonne « Table » par étape** : `Dot: Table 1, Mairie: Table 5` (séparateurs `,` `;` `|`). La table est
créée dans son étape si elle n'existe pas ; un nom seul (`Table 1`) fonctionne comme avant. Une table générale
existante est réutilisée, jamais de doublon ; l'aperçu montre les tables exactes de chaque invité.

---

## 2. Mise à jour

1. cPanel → **Gestionnaire de fichiers** : vider le dossier `~/maj`.
2. Y envoyer **`eventcenter-COMPLET.zip`**, puis clic droit → **Extract**.
3. cPanel → **Terminal** :

   ```bash
   cd ~/maj && bash maj-o2switch.sh
   ```

   À l'étape 3/8 : **« ✓ Musiques conservées (10 fichiers) »**. Les avertissements de l'étape 4/8
   (`SESSION_SECRET non lisible ici…`) sont normaux : appuyer sur Entrée.

Les deux tâches cron (sites expirés à minuit, contrôle de vie toutes les 5 minutes) restent en place.

---

## 3. Vérifications après la mise en ligne (5 minutes)

Sur un **événement de test** (jamais sur celui d'un client) :

| # | Vérification | Attendu |
|---|---|---|
| 1 | `https://events.etan237.com/api/health` | `{"ok":true,"db":true,…}` |
| 2 | Tables → clic sur le nom d'une table | Fenêtre avec la liste, recherche, tri |
| 3 | Cocher 2 personnes → « Transférer vers… » une autre table de la même étape | Elles changent de table |
| 4 | Cocher 1 personne → « Retirer de la table » | Elle quitte la table, reste dans Invités |
| 5 | « Ajouter des invités » → cocher 2 invités → Ajouter | Ils apparaissent dans la liste |
| 6 | Invités → clic sur le badge de table d'un invité | La même fenêtre s'ouvre |
| 7 | Invités → Importer → `Invites_test_complet.csv` (adapter d'abord « Étapes », « Table » et « Catégorie » à l'événement de test) | Colonne « Table » de l'aperçu : tables par étape, « (nouvelle) » |
| 8 | Supprimer les invités et tables de test | — |

---

## 4. En cas de problème

- **Site blanc ou erreur 503 persistante** : cPanel → Setup Node.js App → **Restart**, puis lire la fin de
  `~/logs/node-app.log`.
- **Retour à la version précédente** : `deploy/README.md`, section 7 « Revenir en arrière » (sauvegarde
  `code-AAAAMMJJ-HHMM.zip` dans `~/sauvegardes-eventcenter`). La base n'a pas changé.
