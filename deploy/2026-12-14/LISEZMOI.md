> ℹ **Déployé le 14 décembre.** Version suivante : dossier `2026-12-15/` (paquets de celui-ci retirés).

# Mise à jour du 14 décembre 2026 — events.etan237.com

Version du 14 décembre 2026 (site : correctif galerie + fiabilité des écrans admin).
À appliquer **sur la mise à jour du 10 décembre 2026 (2ᵉ du jour, dossier `2026-12-10-2/`)**.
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

## 1. Ce qui change

**Galerie — « Prendre une photo ou vidéo » ouvre bien l'appareil photo**
- Sur téléphone, le bouton proposait le sélecteur de fichiers (galerie) au lieu de l'appareil photo :
  Android ignore la demande d'appareil photo quand le champ accepte à la fois les images et les vidéos.
- Le bouton ouvre maintenant un petit choix **Photo / Vidéo**, puis directement l'appareil photo
  (caméra arrière), dans le bon mode.
- « Choisir dans la galerie » reste inchangé : sélection d'une ou plusieurs photos / vidéos existantes.
- Sur ordinateur : la fenêtre webcam s'ouvre comme avant ; si aucune caméra n'est disponible, un message
  clair le dit au lieu d'ouvrir la galerie par erreur.

**Fiabilité des écrans admin (Invités, Tables, etc.)**
- Quand le serveur redémarre ou répond 502 / 503 / 504 (mise en veille de l'hébergeur), les lectures,
  modifications et suppressions sont retentées automatiquement (après 1,2 s puis 3 s).
- Message clair au lieu de « Erreur 503 ». Les créations ne sont jamais rejouées automatiquement
  (pas de risque de doublon).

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
| 2 | Sur un **téléphone** : Galerie → « Prendre une photo ou vidéo » → **Photo** | L'appareil photo s'ouvre (pas la galerie) ; la photo est envoyée |
| 3 | Même bouton → **Vidéo** | L'appareil photo s'ouvre en mode vidéo ; la vidéo est envoyée |
| 4 | « Choisir dans la galerie » | La galerie du téléphone s'ouvre, sélection multiple possible |
| 5 | Sur **ordinateur** : même bouton | Fenêtre webcam ; si pas de caméra, message clair (pas la galerie) |
| 6 | Admin → Invités / Tables pendant un **redémarrage** (ou réseau coupé) | Rechargement automatique après quelques secondes au lieu d'une erreur |

---

## 4. En cas de problème

- **Site blanc ou erreur 503 persistante** : cPanel → Setup Node.js App → **Restart**, puis lire la fin de
  `~/logs/node-app.log`.
- **La caméra ne s'ouvre pas sur le téléphone** : vérifier que le navigateur a l'autorisation caméra ;
  sinon utiliser « Choisir dans la galerie ». Sur ordinateur, la webcam nécessite HTTPS (c'est le cas en
  ligne).
- **Retour à la version précédente** : `deploy/README.md`, section 7 « Revenir en arrière » (sauvegarde
  `code-AAAAMMJJ-HHMM.zip` dans `~/sauvegardes-eventcenter`). La base n'a pas changé.
