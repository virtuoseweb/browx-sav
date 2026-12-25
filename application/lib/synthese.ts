// Synthèse d'une tournée (SYNTHESE-TOURNEE-1224, demande de Simon du 2026-12-24) : composition pure, sans lecture. Une ligne par demande : ce que la cliente veut,
// ce que le service a fait, ce qui reste à faire par l'équipe. La lecture : lib/synthese-base.ts ; le rendu : components/synthese-tournee.tsx.
// L'état de chaque demande est celui de maintenant (le groupe de la liste des demandes) : une demande réglée depuis ne réclame plus rien.
import { enBref, sujetAffiche } from './demandes.ts';
import { minusculeInitiale } from './libelles.ts';
import { MODELE_EQUIPE, RECLAMATION_EQUIPE } from './vocabulaire-equipe.ts';
import { attendLEquipe } from './demandes-etat.ts';
import type { GroupeDemandes } from './vocabulaire-equipe.ts';
import { A_DECIDER, SYNTHESE } from './vocabulaire-synthese.ts';
import type { Nature } from './vocabulaire-synthese.ts';

export interface DemandeLue {
  dossier: number;
  cle: string | null; // sujet (lib/demandes-base.ts sujetsDesDossiers)
  sujet: string; // sujet affiché
  groupe: GroupeDemandes; // état de maintenant
  ignoree: boolean; // e-mail ignoré, ou aucune réponse à donner dans cette tournée
  urgente: boolean;
  raison: string | null; // pourquoi le service l'a laissée, en mots
  reponse: { code: string; gabarit: string | null } | null; // partie pendant cette tournée
  envoi: 'prevue' | 'incertaine' | null; // réponse pas encore partie, ou sans confirmation (seulement si aucune n'est partie)
  ticket: { code: string; incertain: boolean } | null; // réclamation Futurlog ouverte par le service pendant cette tournée
  suiteAnnoncee: boolean; // la réponse partie annonce une suite que l'équipe doit donner
  futurlogARepondu: boolean;
  fiche: boolean; // remboursement à valider
  geste: boolean; // action à confirmer
}
export interface LigneSynthese {
  dossier: number; sujet: string; urgente: boolean; nature: Nature | null; demande: string | null;
  reponse: { texte: string | null; type: string | null } | null; envoi: DemandeLue['envoi']; ticket: { nom: string | null; incertain: boolean } | null; raison: string | null; action: string | null; groupe: GroupeDemandes;
}
export interface SyntheseComposee {
  demandes: number; reponses: number; ouvertes: number; sansSuite: number; reclamations: number;
  aVous: LigneSynthese[]; traitees: LigneSynthese[]; suivies: LigneSynthese[];
}

// Texte de la réponse, sans salutation : le gabarit gardé en base (aucune donnée personnelle, contrainte SQL). Ses variables deviennent des mots.
export function texteDuGabarit(gabarit: string | null): string | null {
  if (gabarit === null) return null;
  const t = gabarit.replace(/^\s*(?:bonjour|bonsoir)[^,\n]{0,30},?\s*/iu, '').replace(/\{commande\}/g, '(n° de sa commande)').replace(/\s*\{prenom\}/g, '').replace(/\s+/g, ' ').trim();
  return t === '' ? null : t;
}

function actionDe(d: DemandeLue): string {
  // D'abord ce qui évite un doublon : une réponse ou une réclamation dont on ignore si elle est partie.
  if (d.envoi === 'incertaine') return SYNTHESE.verifierDepart;
  if (d.ticket?.incertain === true) return SYNTHESE.verifierReclamation;
  if (d.fiche) return SYNTHESE.validerFiche;
  if (d.geste) return SYNTHESE.confirmerAction;
  if (d.futurlogARepondu) return SYNTHESE.lireFuturlog;
  if (d.envoi === 'prevue') return SYNTHESE.attendreDepart;
  if (d.ticket !== null) return SYNTHESE.reclamationOuverte;
  const decision = d.cle !== null && Object.hasOwn(A_DECIDER, d.cle) ? A_DECIDER[d.cle]!.action : null;
  if (decision !== null) return decision;
  if (d.suiteAnnoncee) return SYNTHESE.donnerSuite;
  return (d.reponse === null ? SYNTHESE.lireEtRepondre : SYNTHESE.verifierSuite);
}

// Sujet retenu pour la synthèse. Un sujet vague du dossier (« Autre », aucun, « Question avant achat ») cède à un sujet à décider que les deux lectures du
// message voient toutes deux, puis à celui de la sous-catégorie : sinon une réclamation avec photos ou une réponse de la cliente passerait sans son étiquette.
const VAGUES = new Set<string | null>([null, 'autre_sav', 'sans_demande', 'question_avant_achat', 'hors_perimetre']);
export function sujetRetenu(cle: string | null, a: string | null, b: string | null, sousCategorie: string | null): string | null {
  if (!VAGUES.has(cle)) return cle;
  if (a !== null && a === b && Object.hasOwn(A_DECIDER, a)) return a;
  if (sousCategorie !== null && Object.hasOwn(A_DECIDER, sousCategorie)) return sousCategorie;
  return cle;
}

// Raison en milieu de phrase : initiale en minuscule, sans second deux-points.
export const raisonEnPhrase = (r: string): string => minusculeInitiale(r).replace(/[\s\u00a0\u202f]*:[\s\u00a0\u202f]+/g, ', ');

const rang = (l: LigneSynthese): number => (l.urgente ? 0 : l.nature === 'reclamation' ? 1 : l.nature === 'remboursement' ? 2 : 3);

export function composerSynthese(lues: readonly DemandeLue[]): SyntheseComposee {
  const ligne = (d: DemandeLue): LigneSynthese => ({
    dossier: d.dossier, sujet: d.sujet, urgente: d.urgente, groupe: d.groupe, raison: d.raison === null ? null : raisonEnPhrase(d.raison),
    // Le sujet affiché est plus précis que la clé (« Démarchage commercial ») : la phrase du sujet vague serait fausse.
    demande: d.sujet === sujetAffiche(d.cle) ? enBref(d.cle) : null,
    nature: d.fiche ? 'remboursement' : d.cle !== null && Object.hasOwn(A_DECIDER, d.cle) ? A_DECIDER[d.cle]!.nature : null,
    reponse: d.reponse === null ? null : { texte: texteDuGabarit(d.reponse.gabarit), type: MODELE_EQUIPE[d.reponse.code] ?? null },
    envoi: d.envoi, ticket: d.ticket === null ? null : { nom: RECLAMATION_EQUIPE[d.ticket.code] ?? null, incertain: d.ticket.incertain },
    action: attendLEquipe(d.groupe) ? actionDe(d) : null,
  });
  const aVous = lues.filter((d) => attendLEquipe(d.groupe)).map(ligne).sort((a, b) => rang(a) - rang(b) || a.dossier - b.dossier);
  const autres = lues.filter((d) => !attendLEquipe(d.groupe));
  const agi = (d: DemandeLue): boolean => d.reponse !== null || d.envoi !== null || d.ticket !== null;
  const sansSuite = autres.filter((d) => d.ignoree && !agi(d));
  return {
    demandes: lues.length - sansSuite.length, sansSuite: sansSuite.length,
    reponses: lues.filter((d) => d.reponse !== null).length,
    ouvertes: lues.filter((d) => d.ticket !== null && !d.ticket.incertain).length,
    reclamations: aVous.filter((l) => l.nature === 'reclamation').length,
    aVous,
    traitees: autres.filter(agi).map(ligne),
    suivies: autres.filter((d) => !agi(d) && !d.ignoree).map(ligne),
  };
}

// `?tournee=285` : un entier positif, sinon null.
export function lireTournee(brut: string | string[] | undefined): number | null {
  return typeof brut === 'string' && /^[1-9]\d{0,8}$/.test(brut) ? Number(brut) : null;
}
export const hrefTournee = (id: number): string => `/synthese?tournee=${id}`;

const fmt = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long' });
const fmtHeure = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' });
// « jeudi 24 décembre, 19 h 35 » (espaces insécables autour de « h »)
export const dateTournee = (d: Date): string => `${fmt.format(d).replace(/ 1 /, ' 1er ')}, ${fmtHeure.format(d).replace(':', '\u00a0h\u00a0').replace(/^0(\d)/, '$1')}`;
