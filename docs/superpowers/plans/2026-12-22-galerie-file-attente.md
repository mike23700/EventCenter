# Galerie file d’attente Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Permettre d’accumuler plusieurs médias depuis la galerie, même si le téléphone n’en renvoie qu’un, et n’écarter que les fichiers hors critères.

**Architecture:** Extraire le tri valide / invalide et l’envoi unitaire dans des helpers purs. `GalleryUploadButton` garde une file pour la galerie ; la caméra et la webcam restent en envoi immédiat. L’envoi continue après l’échec d’un fichier.

**Tech Stack:** React 18, TypeScript, Vite. Pas de runner de tests dans le projet : vérification par `npm run typecheck` dans `event-center`, plus un contrôle manuel du parcours.

**Spec:** `docs/superpowers/specs/2026-12-22-galerie-file-attente-design.md`

## Global Constraints

- Photo : 10 Mo (`MAX_PHOTO_BYTES`). Vidéo : 200 Mo (`MAX_VIDEO_BYTES`).
- Galerie : accumulation puis envoi. Caméra / webcam : envoi immédiat d’un fichier.
- Un fichier hors critères ne bloque pas les autres.
- Un échec serveur sur un fichier n’arrête pas les suivants.
- Pas de changement serveur, pas de hausse des plafonds.
- Copie `src/` alignée sur `event-center/src/`.
- Ne pas committer sauf demande explicite.

## Review Focus

- Sélection vide (annulation du sélecteur) : la liste ne change pas, aucun message d’erreur.
- Uniquement des fichiers trop lourds : Envoyer inactif, chaque ligne montre son motif.
- Mélange valide / trop lourd : seuls les valides partent ; les trop lourds restent listés.
- Échec serveur sur le 2ᵉ fichier d’un lot de 3 : le 1ᵉ et le 3ᵉ partent ; le message nomme le 2ᵉ.
- Doublon (même nom, même taille, même `lastModified`) : une seule ligne dans la file.

---

### Task 1: Helper de tri des fichiers galerie

**Files:**
- Modify: `event-center/src/lib/media.ts`
- Modify: `src/lib/media.ts`

**Interfaces:**
- Consumes: `validateGalleryFile(file: File): string | null`
- Produces:
  - `GalleryQueueItem = { file: File; error: string | null }`
  - `toGalleryQueueItems(files: File[]): GalleryQueueItem[]`
  - `galleryFileKey(file: File): string` → `` `${file.name}:${file.size}:${file.lastModified}` ``
  - `mergeGalleryQueue(current: GalleryQueueItem[], incoming: File[]): GalleryQueueItem[]` — ignore les clés déjà présentes

- [ ] **Step 1: Ajouter les types et fonctions dans `event-center/src/lib/media.ts`**

`toGalleryQueueItems` applique `validateGalleryFile` à chaque fichier. `mergeGalleryQueue` conserve l’ordre actuel puis ajoute les nouveaux fichiers non déjà présents.

- [ ] **Step 2: Recopier les mêmes exports dans `src/lib/media.ts`**

- [ ] **Step 3: Vérifier le typage**

Run: `npm run typecheck` dans `event-center`  
Expected: succès, aucune erreur TypeScript

---

### Task 2: File d’attente dans le bouton galerie

**Files:**
- Modify: `event-center/src/routes/w/sections/GalleryUploadButton.tsx`
- Modify: `src/routes/w/sections/GalleryUploadButton.tsx`

**Interfaces:**
- Consumes: `mergeGalleryQueue`, `GalleryQueueItem`, `galleryFileKey`
- Produces: état `queue: GalleryQueueItem[]` ; `galleryInput` appelle `addFromGallery(files)` au lieu de `send`

- [ ] **Step 1: Remplacer l’envoi immédiat de la galerie par l’ajout à la file**

`onChange` du champ galerie : `addFromGallery(Array.from(e.target.files ?? []))`, puis vider `e.target.value`. Si `files.length === 0`, ne rien faire.

- [ ] **Step 2: Afficher la file sous les deux boutons**

Si `queue.length > 0` et pas d’envoi en cours :
- titre « N médias prêts »
- une ligne par fichier : nom, motif rouge si `error`, bouton retirer
- bouton « Ajouter d’autres » qui rouvre `galleryInput`
- bouton « Envoyer N médias » où N = nombre d’items sans `error` ; inactif si N = 0

- [ ] **Step 3: Laisser caméra et webcam sur `send([file])` immédiat**

Ne pas passer ces fichiers par la file.

- [ ] **Step 4: Recopier le composant vers `src/routes/w/sections/GalleryUploadButton.tsx`**

- [ ] **Step 5: Vérifier le typage**

Run: `npm run typecheck` dans `event-center`  
Expected: succès

---

### Task 3: Envoi partiel de la file

**Files:**
- Modify: `event-center/src/routes/w/sections/GalleryUploadButton.tsx`
- Modify: `src/routes/w/sections/GalleryUploadButton.tsx`

**Interfaces:**
- Consumes: `queue`, `uploadFile`, `db.from('media').insert`
- Produces: `sendQueue()` qui n’envoie que les items sans `error`, continue après un échec, retire de la file les fichiers envoyés

- [ ] **Step 1: Remplacer le `return` anticipé de `send` pour les lots galerie**

`sendQueue` :
- `total` = items sans `error`
- pour chaque item valide : upload + insert ; en cas d’échec, mémoriser `{ name, message }` et continuer
- retirer de la file les fichiers envoyés avec succès
- laisser dans la file les fichiers `error` et ceux dont l’envoi a échoué
- si au moins un succès : `setSent` et `onSent`
- s’il reste des échecs : message listant chaque nom et motif

- [ ] **Step 2: Garder `send(files)` pour la caméra / webcam, avec le même « continuer après échec » si un jour plusieurs fichiers arrivent**

Pour un seul fichier caméra, le comportement visible reste : succès ou message d’erreur.

- [ ] **Step 3: Recopier vers `src/`**

- [ ] **Step 4: Vérifier le typage**

Run: `npm run typecheck` dans `event-center`  
Expected: succès

---

### Task 4: Vérification manuelle du parcours

**Files:**
- aucun fichier nouveau

- [ ] **Step 1: Lancer le front**

Run: `npm run dev` dans `event-center`

- [ ] **Step 2: Parcours galerie sur ordinateur**

Ouvrir une page galerie. Choisir 2 fichiers, vérifier qu’ils s’ajoutent sans partir. Ajouter un 3ᵉ. Retirer un fichier. Envoyer. Vérifier le message de remerciement.

- [ ] **Step 3: Fichier trop lourd**

Ajouter une photo > 10 Mo et une photo valide. Vérifier que la trop lourde est marquée, que Envoyer n’envoie que la valide, et que la trop lourde reste listée.

- [ ] **Step 4: Caméra / webcam**

Vérifier que « Prendre une photo ou vidéo » envoie encore tout de suite, sans passer par la file.
