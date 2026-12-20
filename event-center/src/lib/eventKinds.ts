/**
 * Types d'événements gérés par la plateforme (mariage, baptême, anniversaire,
 * deuil…). Le type est enregistré tel quel (son libellé) dans
 * `weddings.event_type` ; il adapte :
 *   - le formulaire de création (noms demandés, photo, modèle conseillé) ;
 *   - les textes par défaut du site (« Invitation au baptême de », « Laissez
 *     un petit mot à la famille »…) et du message d'invitation WhatsApp.
 * Les anciens libellés (« Mariage traditionnel », « Bénédiction »…) restent reconnus.
 */

export type EventFamily = 'mariage' | 'naissance' | 'fete' | 'deuil' | 'pro' | 'autre';

export interface EventKind {
  /** Libellé enregistré dans `event_type` et affiché dans les listes. */
  label: string;
  family: EventFamily;
  /** Nom principal (obligatoire) et second nom (null = pas de second nom). */
  nameLabel: string;
  namePlaceholder: string;
  secondaryLabel: string | null;
  secondaryPlaceholder?: string;
  /** Petite ligne au-dessus des noms (couverture, page de garde). */
  kicker: string;
  /** Sous l'enveloppe fermée : « Le mariage de ». */
  envelopeLabel: string;
  /** « l'invitation au mariage de {couple} » → « au mariage de ». */
  inviteTo: string;
  /** À qui l'on écrit (livre d'or, contact) : « aux mariés », « à la famille ». */
  hostsTo: string;
  /** Les organisateurs, sujet d'une phrase : « les mariés », « la famille ». */
  hosts: string;
  /** Photo affichée à côté du titre. */
  photoLabel: string;
  /** Modèle conseillé à la création. */
  suggestedTemplate: string;
  /** Formule de fin du message WhatsApp. */
  closing: string;
}

const wedding = (label: string, kicker = 'Invitation au mariage de'): EventKind => ({
  label,
  family: 'mariage',
  nameLabel: 'Nom de la mariée (ou du marié)',
  namePlaceholder: 'Amandine',
  secondaryLabel: 'Nom du conjoint(e)',
  secondaryPlaceholder: 'Paul',
  kicker,
  envelopeLabel: 'Le mariage de',
  inviteTo: 'au mariage de',
  hostsTo: 'aux mariés',
  hosts: 'les mariés',
  photoLabel: 'Photo des mariés',
  suggestedTemplate: 'florale',
  closing: 'Au plaisir de vous y voir !',
});

export const EVENT_KINDS: EventKind[] = [
  wedding('Mariage'),
  wedding('Mariage traditionnel', 'Invitation au mariage traditionnel de'),
  wedding('Mariage coutumier', 'Invitation au mariage coutumier de'),
  {
    ...wedding('Fiançailles', 'Invitation aux fiançailles de'),
    nameLabel: 'Nom de la fiancée (ou du fiancé)',
    envelopeLabel: 'Les fiançailles de',
    inviteTo: 'aux fiançailles de',
    hostsTo: 'aux fiancés',
    hosts: 'les fiancés',
    photoLabel: 'Photo des fiancés',
  },
  { ...wedding('Bénédiction', 'Invitation à la bénédiction nuptiale de'), envelopeLabel: 'La bénédiction de', inviteTo: 'à la bénédiction nuptiale de' },
  {
    ...wedding('Anniversaire de mariage', "Invitation à l'anniversaire de mariage de"),
    nameLabel: 'Nom de l’épouse (ou de l’époux)',
    envelopeLabel: "L'anniversaire de mariage de",
    inviteTo: "à l'anniversaire de mariage de",
    hostsTo: 'aux époux',
    hosts: 'les époux',
    photoLabel: 'Photo du couple',
  },
  {
    label: 'Baptême',
    family: 'naissance',
    nameLabel: "Prénom de l'enfant",
    namePlaceholder: 'Léa',
    secondaryLabel: null,
    kicker: 'Invitation au baptême de',
    envelopeLabel: 'Le baptême de',
    inviteTo: 'au baptême de',
    hostsTo: 'à la famille',
    hosts: 'les parents',
    photoLabel: "Photo de l'enfant",
    suggestedTemplate: 'ivoire',
    closing: 'Au plaisir de partager ce moment avec vous !',
  },
  {
    label: 'Communion',
    family: 'naissance',
    nameLabel: 'Prénom du (de la) communiant(e)',
    namePlaceholder: 'Samuel',
    secondaryLabel: null,
    kicker: 'Invitation à la communion de',
    envelopeLabel: 'La communion de',
    inviteTo: 'à la communion de',
    hostsTo: 'à la famille',
    hosts: 'la famille',
    photoLabel: 'Photo',
    suggestedTemplate: 'ivoire',
    closing: 'Au plaisir de partager ce moment avec vous !',
  },
  {
    label: 'Naissance / Baby shower',
    family: 'naissance',
    nameLabel: 'Prénom du bébé (ou de la future maman)',
    namePlaceholder: 'Bébé Ngono',
    secondaryLabel: null,
    kicker: 'Venez fêter l’arrivée de',
    envelopeLabel: 'Bienvenue à',
    inviteTo: "à la fête de naissance de",
    hostsTo: 'aux parents',
    hosts: 'les parents',
    photoLabel: 'Photo',
    suggestedTemplate: 'ivoire',
    closing: 'Au plaisir de vous y voir !',
  },
  {
    label: 'Anniversaire',
    family: 'fete',
    nameLabel: 'Prénom de la personne fêtée',
    namePlaceholder: 'Christine',
    secondaryLabel: null,
    kicker: "Invitation à l'anniversaire de",
    envelopeLabel: "L'anniversaire de",
    inviteTo: "à l'anniversaire de",
    hostsTo: 'à la personne fêtée',
    hosts: "l'organisateur",
    photoLabel: 'Photo de la personne fêtée',
    suggestedTemplate: 'terracotta',
    closing: 'On compte sur vous pour faire la fête !',
  },
  {
    label: 'Remise de diplôme',
    family: 'fete',
    nameLabel: 'Prénom du (de la) diplômé(e)',
    namePlaceholder: 'Eric',
    secondaryLabel: null,
    kicker: 'Venez célébrer le diplôme de',
    envelopeLabel: 'La remise de diplôme de',
    inviteTo: 'à la remise de diplôme de',
    hostsTo: 'au (à la) diplômé(e)',
    hosts: "l'organisateur",
    photoLabel: 'Photo',
    suggestedTemplate: 'royal',
    closing: 'Au plaisir de vous y voir !',
  },
  {
    label: 'Départ à la retraite',
    family: 'fete',
    nameLabel: 'Nom de la personne',
    namePlaceholder: 'M. Fotso',
    secondaryLabel: null,
    kicker: 'Venez fêter le départ à la retraite de',
    envelopeLabel: 'Le départ à la retraite de',
    inviteTo: 'au pot de départ à la retraite de',
    hostsTo: "à l'organisateur",
    hosts: "l'organisateur",
    photoLabel: 'Photo',
    suggestedTemplate: 'minimal',
    closing: 'Au plaisir de vous y voir !',
  },
  {
    label: 'Deuil / Obsèques',
    family: 'deuil',
    nameLabel: 'Nom du (de la) défunt(e)',
    namePlaceholder: 'Jean-Pierre Essomba',
    secondaryLabel: null,
    kicker: 'En mémoire de',
    envelopeLabel: 'Hommage à',
    inviteTo: 'aux obsèques de',
    hostsTo: 'à la famille',
    hosts: 'la famille',
    photoLabel: 'Photo du (de la) défunt(e)',
    suggestedTemplate: 'minimal',
    closing: 'Merci de votre présence et de votre soutien.',
  },
  {
    label: 'Veillée / Hommage',
    family: 'deuil',
    nameLabel: 'Nom de la personne honorée',
    namePlaceholder: 'Jean-Pierre Essomba',
    secondaryLabel: null,
    kicker: 'Hommage à',
    envelopeLabel: 'Hommage à',
    inviteTo: "à la veillée en hommage à",
    hostsTo: 'à la famille',
    hosts: 'la famille',
    photoLabel: 'Photo de la personne honorée',
    suggestedTemplate: 'minimal',
    closing: 'Merci de votre présence et de votre soutien.',
  },
  {
    label: 'Soirée / Gala',
    family: 'pro',
    nameLabel: "Nom de l'événement",
    namePlaceholder: 'Gala de fin d’année',
    secondaryLabel: 'Organisateur (facultatif)',
    secondaryPlaceholder: 'Association X',
    kicker: 'Vous êtes invité(e) à',
    envelopeLabel: 'Invitation',
    inviteTo: 'à',
    hostsTo: "à l'organisateur",
    hosts: "l'organisateur",
    photoLabel: 'Logo ou photo',
    suggestedTemplate: 'royal',
    closing: 'Au plaisir de vous y voir !',
  },
  {
    label: 'Conférence / Séminaire',
    family: 'pro',
    nameLabel: "Nom de l'événement",
    namePlaceholder: 'Séminaire 2026',
    secondaryLabel: 'Organisateur (facultatif)',
    secondaryPlaceholder: 'Entreprise X',
    kicker: 'Vous êtes invité(e) à',
    envelopeLabel: 'Invitation',
    inviteTo: 'à',
    hostsTo: "à l'organisateur",
    hosts: "l'organisateur",
    photoLabel: 'Logo',
    suggestedTemplate: 'minimal',
    closing: 'Au plaisir de vous y accueillir.',
  },
  {
    label: 'Autre événement',
    family: 'autre',
    nameLabel: "Nom de l'événement (ou de la personne)",
    namePlaceholder: 'Fête de famille',
    secondaryLabel: 'Second nom (facultatif)',
    kicker: 'Vous êtes invité(e) à',
    envelopeLabel: 'Invitation',
    inviteTo: 'à',
    hostsTo: 'aux organisateurs',
    hosts: 'les organisateurs',
    photoLabel: 'Photo',
    suggestedTemplate: 'florale',
    closing: 'Au plaisir de vous y voir !',
  },
];

export const EVENT_FAMILY_LABELS: Record<EventFamily, string> = {
  mariage: 'Mariage et couple',
  naissance: 'Naissance et enfance',
  fete: 'Fêtes',
  deuil: 'Deuil',
  pro: 'Soirées et professionnel',
  autre: 'Autre',
};

/** Type d'un événement (par défaut : Mariage, pour les anciens enregistrements). */
export function eventKind(eventType: string | null | undefined): EventKind {
  return EVENT_KINDS.find((k) => k.label === eventType) ?? EVENT_KINDS[0];
}
