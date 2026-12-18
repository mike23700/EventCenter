> ℹ **Déployé le 15 décembre.** Version suivante : dossier `2026-12-18/` (paquets de celui-ci retirés).

# Mise à jour du 15 décembre 2026 (2ᵉ du jour) — events.etan237.com

Version : commit `21e5437` (branche `main`, poussée sur GitHub).
À appliquer **sur la version en ligne du 14 ou du 15 décembre** (dossiers `2026-12-14/` ou `2026-12-15/`) : le
paquet contient tout le site, il inclut donc aussi l'envoi groupé des pass du kit `2026-12-15/`.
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

## 1. Ce qui change (onglet « Invités » et site public)

**Nouveau dans ce kit :**
- **Icône QR d'un invité** → fenêtre **« Pass de [nom] »** (au lieu de télécharger le QR seul) : aperçu du pass,
  **Télécharger le pass**, Copier / Partager, Ouvrir WhatsApp (si l'invité a un numéro), date d'envoi si déjà envoyé.
- **Même pass partout** : l'image téléchargée dans l'admin est le pass complet (nom, places, table(s), référence,
  QR, date), identique à celui envoyé sur WhatsApp et à celui du site public.
- **Site public** : « Enregistrer / Partager mon pass » attend les détails s'ils ne sont pas encore chargés
  (plus jamais de pass sans table ou avec une seule place par erreur).

**Rappel du kit `2026-12-15/` (inclus)** : envoi groupé des pass sur WhatsApp (« Envoyer les pass (n) »), message
personnalisable, badge « Pass ✓ ». L'envoi des invitations (« Envoyer sur WhatsApp (n) ») est inchangé.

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
| 3 | Cliquer l'**icône QR** de l'invité | Fenêtre « Pass de … » avec l'aperçu du pass complet |
| 4 | « Télécharger le pass » | Image complète (nom, places, table, QR), pas le QR seul |
| 5 | Cocher l'invité → **« Envoyer les pass (1) »** → copier / partager → WhatsApp | Vous recevez l'image du pass et le message |
| 6 | Site public, lien personnel de l'invité → « Enregistrer mon pass » | Même image que l'étape 4 |
| 7 | Scanner le QR reçu dans l'onglet « Entrée » | L'invité est pointé présent |

---

## 4. En cas de problème

- **Site blanc ou erreur 503 persistante** : cPanel → Setup Node.js App → **Restart**, puis lire la fin de
  `~/logs/node-app.log`.
- **Retour à la version précédente** : `deploy/README.md`, section 7 « Revenir en arrière » (sauvegarde
  `code-AAAAMMJJ-HHMM.zip` dans `~/sauvegardes-eventcenter`). La base n'a pas changé.
