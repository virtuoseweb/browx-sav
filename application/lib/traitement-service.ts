// Ce que le service a fait, ou aurait fait, d'une demande (lot « Demandes justes ») : fonctions pures, sans base ni réseau, testées par
// lib/traitement-service.spec.ts. Les faits (lib/demandes-base.ts, traitementsDesDemandes) sont des codes et des dates ; les mots viennent de
// lib/vocabulaire-equipe.ts. « A envoyé » / « a ouvert » seulement quand une ligne d'envoi ou de réclamation existe ; tout le reste est au conditionnel,
// quel que soit le mode des passages (le mode explique pourquoi, il ne décide pas du temps du verbe).
import type { TraitementLu } from './demandes-base.ts';
import { MODELE_EQUIPE, RECLAMATION_EQUIPE, TRAITEMENT } from './vocabulaire-equipe.ts';

const SANS_SUITE: readonly string[] = ['exception', 'aucune_action'];
const choisit = (route: string): boolean => !SANS_SUITE.includes(route);
const RECLAMATIONS = ['F1', 'F2', 'F3', 'F4', 'F5'];
const nom = (table: Readonly<Record<string, string>>, code: string): string | null => (Object.hasOwn(table, code) ? table[code]! : null);

// La phrase « le service aurait… » d'une route (décision réelle ou ligne d'ombre) : réponse type nommée, réclamation ou relance Futurlog, sinon
// « aurait répondu seul » ; null quand la route ne choisit rien.
export function phraseAurait(route: string, codeMessage: string | null, actions: readonly string[] = []): string | null {
  const f = actions.find((a) => RECLAMATIONS.includes(a));
  if (f !== undefined) return nom(RECLAMATION_EQUIPE, f) === null ? TRAITEMENT.auraitRepondu : f === 'F4' || f === 'F5' ? TRAITEMENT.auraitRelance(nom(RECLAMATION_EQUIPE, f)!) : TRAITEMENT.auraitOuvert(nom(RECLAMATION_EQUIPE, f)!);
  if (!choisit(route)) return null;
  const m = codeMessage === null ? null : nom(MODELE_EQUIPE, codeMessage);
  return m === null ? TRAITEMENT.auraitRepondu : TRAITEMENT.auraitEnvoye(m);
}

export interface TraitementEnMots { service: string | null; equipe: string | null }
// `raison` : la raison d'équipe d'une ombre qui laisserait la demande à l'équipe (null : aucune raison propre).
// `dire` : la date en mots (lib/demandes.ts quand, passée ici pour ne pas fermer un cycle d'imports).
export function traitementEnMots(t: TraitementLu, dire: (d: Date) => string, raison: string | null = null): TraitementEnMots {
  let service: string | null = null;
  if (t.ticket !== null && RECLAMATIONS.includes(t.ticket.codeAction) && nom(RECLAMATION_EQUIPE, t.ticket.codeAction) !== null) {
    service = t.ticket.statut === 'cree' ? TRAITEMENT.aOuvert(nom(RECLAMATION_EQUIPE, t.ticket.codeAction)!, dire(t.ticket.le)) : TRAITEMENT.vaOuvrir(nom(RECLAMATION_EQUIPE, t.ticket.codeAction)!);
  } else if (t.envoi !== null && nom(MODELE_EQUIPE, t.envoi.codeMessage) !== null) {
    const n = nom(MODELE_EQUIPE, t.envoi.codeMessage)!;
    service = t.envoi.statut === 'envoye' ? TRAITEMENT.aEnvoye(n, dire(t.envoi.le)) : TRAITEMENT.vaEnvoyer(n);
  } else if (t.decision !== null && (choisit(t.decision.route) || t.decision.actions.some((a) => RECLAMATIONS.includes(a)))) {
    service = phraseAurait(t.decision.route, t.decision.codeMessage, t.decision.actions);
  } else if (t.ombre !== null) {
    service = choisit(t.ombre.routeAujourdhui) ? phraseAurait(t.ombre.routeAujourdhui, t.ombre.codeMessage) : TRAITEMENT.auraitLaisse(raison);
  }
  const e = t.reponseEquipe;
  const equipe = e === null ? null : e.partie === false ? TRAITEMENT.reponseVaPartir : TRAITEMENT.vousAvezRepondu[e.source](e.le === null ? null : dire(e.le));
  return { service, equipe };
}
