// Étiquette d'état d'une demande (réunion du 17/12 : la cliente lisait mal les étiquettes) : les mots de lib/demandes.ts etatEnMots, la couleur de
// lib/demandes-etat.ts familleEtat (qui doit agir), et le sens en infobulle (SENS_ETATS). Une seule forme pour la liste, l'affichage par cliente,
// la fiche d'une cliente et la page d'une demande ; la légende repliable de la liste montre les mêmes étiquettes avec leur phrase.
import { Marqueur } from '../lib/affichage.tsx';
import { etatEnMots } from '../lib/demandes.ts';
import { FAMILLE_GROUPE, FAMILLE_URGENTE, familleEtat } from '../lib/demandes-etat.ts';
import { DEMANDES, LEGENDE_ETATS, SENS_ETATS, SERVICE_A_REPONDU } from '../lib/vocabulaire-equipe.ts';
import type { GroupeDemandes } from '../lib/vocabulaire-equipe.ts';
import type { ReactNode } from 'react';

export const sensEtat = (groupe: GroupeDemandes, prise: boolean): string =>
  prise && groupe !== 'reglees' ? SENS_ETATS.prise : SENS_ETATS[groupe];

export function MarqueurEtat({ groupe, prise }: { groupe: GroupeDemandes; prise: boolean }) {
  return <Marqueur famille={familleEtat(groupe, prise)} titre={sensEtat(groupe, prise)}>{etatEnMots(groupe, prise)}</Marqueur>;
}

export const MarqueurUrgente = () => <Marqueur famille={FAMILLE_URGENTE} titre={SENS_ETATS.urgente}>{LEGENDE_ETATS.urgente}</Marqueur>;
// Réunion du 21/12 : une conversation de la demande a un message non lu dans Gmail (fils gardés en base, lib/demandes-base.ts nonLuEnBase).
export const MarqueurNonLu = () => <Marqueur famille={FAMILLE_GROUPE.aVous} titre={SENS_ETATS.nonLu}>{LEGENDE_ETATS.nonLu}</Marqueur>;
export const MarqueurService = () => <Marqueur famille={FAMILLE_GROUPE.traitees} titre={SERVICE_A_REPONDU.sens}>{SERVICE_A_REPONDU.libelle}</Marqueur>;
export const MarqueurFuturlog = () => <Marqueur famille={FAMILLE_GROUPE.attente} titre={SENS_ETATS.futurlog}>{DEMANDES.futurlog.attente}</Marqueur>;

// Légende repliable, sous les onglets de la liste : chaque étiquette telle qu'elle apparaît, puis sa phrase. Fermée par défaut (« moins, c'est plus »).
const LIGNES: { cle: string; marqueur: ReactNode; sens: string }[] = [
  { cle: 'aVous', marqueur: <MarqueurEtat groupe="aVous" prise={false} />, sens: SENS_ETATS.aVous },
  { cle: 'aConfirmer', marqueur: <MarqueurEtat groupe="aConfirmer" prise={false} />, sens: SENS_ETATS.aConfirmer },
  { cle: 'prise', marqueur: <MarqueurEtat groupe="attente" prise />, sens: SENS_ETATS.prise },
  { cle: 'urgente', marqueur: <MarqueurUrgente />, sens: SENS_ETATS.urgente },
  { cle: 'attente', marqueur: <MarqueurEtat groupe="attente" prise={false} />, sens: SENS_ETATS.attente },
  { cle: 'futurlog', marqueur: <MarqueurFuturlog />, sens: SENS_ETATS.futurlog },
  { cle: 'nonLu', marqueur: <MarqueurNonLu />, sens: SENS_ETATS.nonLu },
  { cle: 'service', marqueur: <MarqueurService />, sens: SERVICE_A_REPONDU.sens },
  { cle: 'traitees', marqueur: <MarqueurEtat groupe="traitees" prise={false} />, sens: SENS_ETATS.traitees },
  { cle: 'reglees', marqueur: <MarqueurEtat groupe="reglees" prise={false} />, sens: SENS_ETATS.reglees },
  { cle: 'autre', marqueur: <MarqueurEtat groupe="autre" prise={false} />, sens: SENS_ETATS.autre },
];

export function LegendeEtats() {
  return (
    <details className="legende-etats" data-legende-etats>
      <summary className="legende-etats-resume">{LEGENDE_ETATS.titre}</summary>
      <dl className="legende-etats-liste">
        {LIGNES.map((l) => (
          <div key={l.cle} className="legende-etats-ligne" data-legende={l.cle}>
            <dt>{l.marqueur}</dt>
            <dd className="secondaire">{l.sens}</dd>
          </div>
        ))}
      </dl>
      <p className="caption secondaire marge-nulle">{LEGENDE_ETATS.couleurs}</p>
    </details>
  );
}
