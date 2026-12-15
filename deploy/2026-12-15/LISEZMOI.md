> ℹ **Remplacé par le dossier `2026-12-15-2/`** (qui contient aussi cette version) : paquets de celui-ci retirés.

# Mise à jour du 15 décembre 2026 — events.etan237.com

Version : commit `6d859c8` (branche `main`, poussée sur GitHub).
À appliquer **sur la mise à jour du 14 décembre 2026 déjà en ligne** (dossier `2026-12-14/`).
**Aucune migration de base**, aucune nouvelle dépendance serveur, l'API ne change pas (seul le site change).
Paquet léger (≈ 2 Mo) : les musiques déjà sur le serveur sont conservées par le script.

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
| `SHA256SUMS.txt` | Empreintes pour vérifier que les fichiers sont arrivés intacts |

---

## 1. Ce qui change (onglet « Invités »)

**Envoi groupé des pass sur WhatsApp** : cocher des invités → **« Envoyer les pass (n) »**.
- Pour chaque invité : l'image de son pass (la même que sur le site : nom, places, table(s), référence, QR
  d'entrée, date) et son message.
- **Ordinateur** : « 1. Copier le pass » → « 2. Ouvrir WhatsApp » (conversation de l'invité, message déjà écrit)
  → coller l'image (Ctrl+V) → Envoyer.
- **Téléphone** : « Partager le pass » → WhatsApp → choisir le contact → Envoyer.
- Message **personnalisable** (variables `{nom}` `{couple}` `{places}` `{table}` `{ref}` `{lien}` `{date}`),
  adapté au type d'événement, mémorisé sur l'appareil. Badge **« Pass ✓ »** dans la liste.

L'envoi des invitations (**« Envoyer sur WhatsApp (n) »**) est **inchangé**.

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

Sur un **événement de test**, avec un invité de test dont le numéro WhatsApp est le vôtre :

| # | Vérification | Attendu |
|---|---|---|
| 1 | `https://events.etan237.com/api/health` | `{"ok":true,"db":true,…}` |
| 2 | Invités → cocher l'invité → **« Envoyer sur WhatsApp (1) »** | Comme avant : WhatsApp s'ouvre avec le message d'invitation |
| 3 | Cocher l'invité → **« Envoyer les pass (1) »** | Aperçu du pass (nom, places, table, QR) et du message |
| 4 | Ordinateur : « 1. Copier le pass » puis « 2. Ouvrir WhatsApp », coller (Ctrl+V), envoyer | Vous recevez l'image du pass et le message |
| 5 | Téléphone : même chose avec « Partager le pass » → WhatsApp | Image + message dans la conversation choisie |
| 6 | Scanner le QR reçu dans l'onglet « Entrée » | L'invité est pointé présent |
| 7 | « Personnaliser » le message, fermer, rouvrir | Le message modifié est gardé ; « Rétablir le message par défaut » fonctionne |

---

## 4. En cas de problème

- **Site blanc ou erreur 503 persistante** : cPanel → Setup Node.js App → **Restart**, puis lire la fin de
  `~/logs/node-app.log`.
- **Retour à la version précédente** : `deploy/README.md`, section 7 « Revenir en arrière » (sauvegarde
  `code-AAAAMMJJ-HHMM.zip` dans `~/sauvegardes-eventcenter`). La base n'a pas changé.
