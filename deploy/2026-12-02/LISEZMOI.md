> ℹ **Déployé le 2 décembre.** Version suivante : dossier `2026-12-09/` (paquets de celui-ci retirés).

# Mise à jour du 2 décembre 2026 — events.etan237.com

Version : commit `7d42c2a` (branche `main`, poussée sur GitHub).
À appliquer **sur la version du 1ᵉʳ décembre déjà en ligne**. **Aucune migration de base**, aucune nouvelle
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
| `Invites_numeros_etrangers.xlsx` | Fichier de test de l'import avec numéros étrangers (résultat attendu dans sa feuille « Lisez-moi ») |
| `SHA256SUMS.txt` | Empreintes pour vérifier que les fichiers sont arrivés intacts |

---

## 1. Ce qui change

**Numéros de téléphone étrangers** (retour client : « erreur d'importation » sur les invités de l'étranger)
- Cameroun : 9 chiffres comme avant (+237, 00237, espaces acceptés). Les numéros déjà enregistrés ne changent pas.
- Étranger : accepté avec `+` ou `00` (`+33 6 12 34 56 78`, `0033…`), ou sans le `+` qu'Excel retire
  (`33612345678`) ; gardé avec son indicatif, et le lien WhatsApp ouvre la bonne conversation.
- Import Excel : réglage **« Numéros sans indicatif »** (Cameroun, France, Belgique, Suisse, Canada…) pour les
  numéros écrits au format national (`06 12 34 56 78`). Un numéro invalide est ignoré avec un avertissement,
  l'invité est importé quand même.
- Partout ailleurs (ajout manuel d'un invité, téléphone de contact, réservation, « Retrouver mon pass »,
  questionnaire) : saisie internationale, avec une aide et un message d'erreur précis.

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

La tâche cron (sites expirés) déjà en place ne change pas.

---

## 3. Vérifications après la mise en ligne (5 minutes)

| # | Vérification | Attendu |
|---|---|---|
| 1 | Ouvrir `https://events.etan237.com/` puis `…/music/canon-pachelbel.mp3` | Accueil normal ; le morceau se lit |
| 2 | Événement de test → Invités → **Importer** → `Invites_numeros_etrangers.xlsx` | « 20 invité(s) à importer · 2 ligne(s) ignorée(s) » ; numéros +33, +32, +1… affichés |
| 3 | Dans la fenêtre d'import, passer « Numéros sans indicatif » sur **France (+33)** | Ligne 18 : `06 98 76 54 32` devient `+33 6 98 76 54 32` |
| 4 | Importer, puis 💬 WhatsApp sur « Claire Dupont » | La conversation s'ouvre sur +33 6 12 34 56 78 |
| 5 | Sur le site : « Retrouver mon pass » avec « Claire Dupont » et `+33 6 12 34 56 78` | Pass trouvé |
| 6 | Ajouter un invité à la main avec `+32 470 12 34 56` | Enregistré, affiché +32470123456 |
| 7 | Supprimer les invités de test de l'événement de test | — |
| 8 | Refaire l'import du fichier du client | Les numéros étrangers sont gardés |

---

## 4. En cas de problème

- **Site blanc ou erreur 503** : cPanel → Setup Node.js App → **Restart**, puis lire `~/eventcenter-repo/server/stderr.log`.
- **Retour à la version précédente** : `deploy/README.md`, section 7 « Revenir en arrière » (sauvegarde
  `code-AAAAMMJJ-HHMM.zip` dans `~/sauvegardes-eventcenter`). La base n'a pas changé.
