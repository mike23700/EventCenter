> ℹ **Déployé le 9 décembre.** Version suivante : dossier `2026-12-10/` (paquets de celui-ci retirés).

# Mise à jour du 9 décembre 2026 — events.etan237.com

Version : commit `1d696b4` (branche `main`, poussée sur GitHub).
À appliquer **sur la version du 2 décembre déjà en ligne**. **Aucune migration de base**, aucune nouvelle
dépendance serveur. Paquet léger (≈ 2 Mo) : les musiques déjà sur le serveur sont conservées par le script.

---

## Contenu du dossier

| Fichier | Rôle |
|---|---|
| **`eventcenter-COMPLET.zip`** | **Le seul fichier à envoyer sur o2switch** (contient tout ce qui suit) |
| `maj-o2switch.sh` | Script de mise à jour (sauvegardes, fichiers, dépendances, redémarrage, vérifications ; garde les musiques) |
| `1-site.zip` | Site compilé (sans les musiques) → `~/eventcenter-repo/dist` |
| `2-api.zip` | API compilée → `~/eventcenter-repo/server` |
| `3-sql.zip` | Migrations 18 à 21 (déjà appliquées : rien de nouveau) |
| `uploads.htaccess` | Seulement si les photos étaient servies par Apache (pas le cas actuellement) |
| `SHA256SUMS.txt` | Empreintes pour vérifier que les fichiers sont arrivés intacts |

---

## 1. Ce qui change (retour de production du 9/12 : « Erreur 503 » et « lien plus valide »)

**Cause** : o2switch (Passenger) met l'application en veille quand elle ne reçoit plus de visite, puis la relance
au visiteur suivant (des dizaines de fois par jour d'après `~/logs/node-app.log`). Une demande qui tombe pendant
l'arrêt ou la relance recevait « Erreur 503 », et le site en concluait à tort que le lien était invalide.

- **Site** : nouvel essai automatique (après 1 s puis 3 s) quand l'hébergeur répond 502 / 503 / 504 ou que le
  réseau coupe ; si la panne dure : « Le site est momentanément surchargé ou en cours de redémarrage… ».
- **« Ce lien d'invitation n'est plus valide »** : seulement si le serveur répond vraiment que le lien est
  inconnu ; l'invité mémorisé sur le téléphone n'est plus oublié en cas de panne.
- **API** : délais maximum vers la base (connexion 8 s, requête 20 s) au lieu d'une attente sans fin.
- **API** : contrôle de vie `https://events.etan237.com/api/health`, appelé toutes les 5 minutes par une tâche
  cron (étape 4) pour que l'application ne s'endorme plus.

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
4. **Nouvelle tâche cron (une seule fois)** — garde l'application éveillée : cPanel → **Tâches Cron** →
   « Ajouter une nouvelle tâche cron » → Paramètres communs **Une fois toutes les cinq minutes** (`*/5 * * * *`),
   commande :

   ```bash
   curl -s -o /dev/null https://events.etan237.com/api/health
   ```

   La tâche des sites expirés (minuit) reste en place, rien à changer.

---

## 3. Vérifications après la mise en ligne (5 minutes)

| # | Vérification | Attendu |
|---|---|---|
| 1 | Ouvrir `https://events.etan237.com/api/health` | `{"ok":true,"db":true,…}` |
| 2 | Ouvrir `https://events.etan237.com/` puis `…/music/canon-pachelbel.mp3` | Accueil normal ; le morceau se lit |
| 3 | Ouvrir un lien personnel d'invité (🔗 dans Invités) sur un téléphone | « Bonjour <prénom> ! », pas de bandeau « lien plus valide » |
| 4 | Modifier une lettre du code du lien et l'ouvrir | Bandeau « Ce lien d'invitation n'est plus valide » (le cas normal) |
| 5 | S'inscrire depuis la section Confirmation avec un numéro de test | Pass reçu ; supprimer ensuite cet invité |
| 6 | Le surlendemain, Terminal : `for d in 2026-12-08 2026-12-11; do echo "$d : $(grep -c "$d.*eventcenter-repo" ~/logs/node-app.log)"; done` | Beaucoup moins de lignes le 11 que le 8 (l'application ne s'endort plus) |

---

## 4. En cas de problème

- **Site blanc ou erreur 503 persistante** : cPanel → Setup Node.js App → **Restart**, puis lire la fin de
  `~/logs/node-app.log`.
- **Retour à la version précédente** : `deploy/README.md`, section 7 « Revenir en arrière » (sauvegarde
  `code-AAAAMMJJ-HHMM.zip` dans `~/sauvegardes-eventcenter`). La base n'a pas changé.
