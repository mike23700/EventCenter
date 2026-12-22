# Galerie invités : file d’attente et envoi partiel

Date : 2026-12-22  
Statut : approuvé

## Intention

Un invité doit pouvoir envoyer plusieurs photos ou vidéos même si son téléphone n’en laisse choisir qu’une à la fois. Un fichier hors critères ne doit plus bloquer l’envoi des autres.

## Contexte

Le bouton « Choisir dans la galerie » ouvre un champ `multiple`. Sur certains Android, le sélecteur ne renvoie qu’un fichier et chaque nouveau choix remplace le précédent. Aujourd’hui, dès qu’un fichier du lot dépasse la taille autorisée, aucun fichier n’est envoyé.

Plafonds actuels, inchangés :

- photo : 10 Mo (`MAX_PHOTO_BYTES`)
- vidéo : 200 Mo (`MAX_VIDEO_BYTES`)

## Parcours galerie

1. « Choisir dans la galerie » ajoute les fichiers choisis à une liste. Rien n’est envoyé à ce moment.
2. Rouvrir la galerie ajoute d’autres fichiers à la même liste.
3. Chaque ligne peut être retirée.
4. Un fichier trop lourd reste dans la liste, marqué comme non envoyable, avec le motif.
5. « Envoyer » n’envoie que les fichiers valides. Les fichiers refusés restent listés avec leur motif.

Libellés :

- liste : « N médias prêts »
- ajout : « Ajouter d’autres »
- envoi : « Envoyer N médias » (N = fichiers valides)
- si aucun fichier valide : le bouton Envoyer est inactif

## Photo / vidéo prises sur le moment

« Prendre une photo ou vidéo » et la webcam ordinateur restent un envoi immédiat d’un seul fichier.

## Pendant l’envoi

Les fichiers valides partent un par un. Si l’un échoue côté serveur, les suivants partent quand même. À la fin :

- succès : le message de remerciement actuel, avec le nombre réellement envoyé
- échecs : le nombre envoyé et le nom de chaque fichier en échec
- les fichiers refusés avant envoi restent visibles avec leur motif

## Hors scope

- changement serveur
- hausse des plafonds 10 Mo / 200 Mo
- détection WhatsApp ou consigne « ouvrir dans Chrome »
- boutons séparés Photos / Vidéos

## Fichiers

- `event-center/src/routes/w/sections/GalleryUploadButton.tsx` : file d’attente, envoi partiel
- `event-center/src/lib/media.ts` : seulement si un helper de tri valide / invalide y est placé
- `src/` : même comportement, pour éviter deux versions divergentes
