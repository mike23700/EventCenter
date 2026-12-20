<?php

namespace App\Support;

/**
 * Formulations selon le type d'événement (weddings.event_type) — même table
 * que server/src/eventWording.ts et src/lib/eventKinds.ts. Inconnu : mariage.
 */
final class EventWording
{
    private const WORDING = [
        'Mariage' => ['inviteTo' => 'au mariage de', 'hosts' => 'les mariés', 'verb' => 'invité(e)'],
        'Mariage traditionnel' => ['inviteTo' => 'au mariage traditionnel de', 'hosts' => 'les mariés', 'verb' => 'invité(e)'],
        'Mariage coutumier' => ['inviteTo' => 'au mariage coutumier de', 'hosts' => 'les mariés', 'verb' => 'invité(e)'],
        'Fiançailles' => ['inviteTo' => 'aux fiançailles de', 'hosts' => 'les fiancés', 'verb' => 'invité(e)'],
        'Bénédiction' => ['inviteTo' => 'à la bénédiction nuptiale de', 'hosts' => 'les mariés', 'verb' => 'invité(e)'],
        'Anniversaire de mariage' => ['inviteTo' => "à l'anniversaire de mariage de", 'hosts' => 'les époux', 'verb' => 'invité(e)'],
        'Baptême' => ['inviteTo' => 'au baptême de', 'hosts' => 'les parents', 'verb' => 'invité(e)'],
        'Communion' => ['inviteTo' => 'à la communion de', 'hosts' => 'la famille', 'verb' => 'invité(e)'],
        'Naissance / Baby shower' => ['inviteTo' => 'à la fête de naissance de', 'hosts' => 'les parents', 'verb' => 'invité(e)'],
        'Anniversaire' => ['inviteTo' => "à l'anniversaire de", 'hosts' => "l'organisateur", 'verb' => 'invité(e)'],
        'Remise de diplôme' => ['inviteTo' => 'à la remise de diplôme de', 'hosts' => "l'organisateur", 'verb' => 'invité(e)'],
        'Départ à la retraite' => ['inviteTo' => 'au pot de départ à la retraite de', 'hosts' => "l'organisateur", 'verb' => 'invité(e)'],
        'Deuil / Obsèques' => ['inviteTo' => 'aux obsèques de', 'hosts' => 'la famille', 'verb' => 'convié(e)'],
        'Veillée / Hommage' => ['inviteTo' => 'à la veillée en hommage à', 'hosts' => 'la famille', 'verb' => 'convié(e)'],
        'Soirée / Gala' => ['inviteTo' => 'à', 'hosts' => "l'organisateur", 'verb' => 'invité(e)'],
        'Conférence / Séminaire' => ['inviteTo' => 'à', 'hosts' => "l'organisateur", 'verb' => 'invité(e)'],
        'Autre événement' => ['inviteTo' => 'à', 'hosts' => 'les organisateurs', 'verb' => 'invité(e)'],
    ];

    /** @return array{inviteTo: string, hosts: string, verb: string} */
    public static function of(mixed $eventType): array
    {
        return (is_string($eventType) && isset(self::WORDING[$eventType]))
            ? self::WORDING[$eventType]
            : self::WORDING['Mariage'];
    }
}
