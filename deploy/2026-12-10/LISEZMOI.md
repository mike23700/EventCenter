> ℹ **Déployé le 10 décembre.** Version suivante : dossier `2026-12-10-2/` (paquets de celui-ci retirés).

# Mise à jour du 10 décembre 2026 — events.etan237.com

Version : commit `d8589dc` (branche `main`, poussée sur GitHub).
À appliquer **sur la version du 9 décembre déjà en ligne**. **Aucune migration de base**, aucune nouvelle
dépendance serveur, l'API ne change pas (seul le site change). Paquet léger (≈ 2 Mo) : les musiques déjà sur
le serveur sont conservées par le script.

---

## Contenu du dossier

| Fichier | Rôle |
|---|---|
| **`eventcenter-COMPLET.zip`** | **Le seul fichier à envoyer sur o2switch** (contient tout ce qui suit) |
| `maj-o2switch.sh` | Script de mise à jour (sauvegardes, fichiers, dépendances, redémarrage, vérifications ; garde les musiques) |
| `1-site.zip` | Site compilé (sans les musiques) → `~/eventcenter-repo/dist` |
| `2-api.zip` | API compilée → `~/eventcenter-repo/server` (identique au 9 décembre) |
| `3-sql.zip` | Migrations 18 à 21 (déjà appliquées : rien de nouveau) |
| `uploads.htaccess` | Seulement si les photos étaient servies par Apache (pas le cas actuellement) |
| `Invites_tables_test.csv` | Fichier de test de l'import avec la colonne « Table » |
| `SHA256SUMS.txt` | Empreintes pour vérifier que les fichiers sont arrivés intacts |

---

## 1. Ce qui change (onglet « Invités »)

- **Recherche** : par nom (sans tenir compte des accents ni des majuscules), téléphone ou nom de table.
- **Tri** : ordre d'ajout, A → Z, Z → A (boutons, ou clic sur l'en-tête « Nom »).
- **Colonne « Table »** dans la liste.
- **Sélection multiple** :
  - « Supprimer (n) », avec confirmation qui liste les noms ;
  - « Attribuer à une table » : invités non conviés à l'étape de la table ignorés, invités déjà placés à une
    autre table de la même étape déplacés, capacité affichée et dépassement signalé.
- **Import Excel / CSV** : nouvelle colonne **« Table »** (nom de la table). L'invité est placé à cette table pour
  chaque étape à laquelle il est convié ; les tables absentes sont créées en tables « générales » (option
  désactivable ; nombre de places à régler ensuite dans l'onglet « Tables »). Le modèle téléchargeable contient
  la colonne.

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
| 2 | Invités → taper une partie d'un nom sans accent (ex. « emilie ») | La liste se filtre, compteur « n / total » |
| 3 | Boutons « A → Z » puis « Z → A » | Tri par nom dans les deux sens |
| 4 | Invités → **Importer** → `Invites_tables_test.csv` (adapter d'abord ses colonnes « Étapes » et « Table » aux étapes / tables de l'événement de test) | Colonne « Table » dans l'aperçu ; tables absentes marquées « (nouvelle) » |
| 5 | Importer | Bilan « n invité(s) importé(s), n placé(s) à table ; n table(s) créée(s) » ; colonne « Table » remplie |
| 6 | Cocher 3 invités → « Attribuer à une table » → choisir une table | Résumé (à placer / déplacés / non conviés), puis placement |
| 7 | Cocher les invités de test → « Supprimer (n) » → confirmer | Invités supprimés ; supprimer aussi les tables créées dans l'onglet « Tables » |

---

## 4. En cas de problème

- **Site blanc ou erreur 503 persistante** : cPanel → Setup Node.js App → **Restart**, puis lire la fin de
  `~/logs/node-app.log`.
- **Retour à la version précédente** : `deploy/README.md`, section 7 « Revenir en arrière » (sauvegarde
  `code-AAAAMMJJ-HHMM.zip` dans `~/sauvegardes-eventcenter`). La base n'a pas changé.
