// Préparation d'une fiche depuis une décision (H13, lot X, `h12/h13-fonctionnel.md` §4.1) : conclusion PURE, partagée par l'ombre (jobs/ombre-humain.ts,
// fiche SIMULÉE) et le réel (jobs/actions.ts apresDecision, fiche RÉELLE), pour que les deux ne divergent jamais. Aucun appel, aucune base.
//  - gesteDeDecision : sur l'entrée que le routeur a vue et sa sortie SEULE (sortieDuRouteurSeul : un choix du moteur ne fait jamais naître un geste),
//    une annulation ou une modification d'adresse (core/gestes.ts conclureGeste). Le renvoi naît d'un constat d'une personne, jamais d'un message.
//  - ficheDeDecision : un remboursement conclu dû (core/remboursement.ts conclureRemboursement), voie 1 seule, jamais sur le flux 2.
// Identité : voie 1 seule (même adresse que la commande, expéditeur authentifié, sans Reply-To différent, n° fort). Commande lue par le routeur.
import { conclureGeste } from './gestes.ts';
import type { TypeGeste, VoieGeste } from './gestes.ts';
import { conclureRemboursement } from './remboursement.ts';
import type { MontantsLus, RegleRemboursement } from './remboursement.ts';
import { lexiqueAdresse } from './route.ts';
import type { Entree, Sortie } from './route/types.ts';

// MOTEUR-ROUTES-OMBRE : sortie d'un rang sans le choix du moteur. Une étape moteur_* dont la route n'est plus l'exception (choix, valeur à renseigner)
// redevient l'exception d'origine de la reprise (motif, règle §3.1, aucun code) : celle que le routeur rendait seul.
export function sortieDuRouteurSeul(s: Sortie): Sortie {
  const r = s.diagnostic.reprise;
  if (!s.diagnostic.etape.startsWith('moteur_') || s.route === 'exception' || r === undefined) return s;
  return { ...s, route: 'exception', routeAujourdhui: 'exception', codeMessage: null, modele: null, motif: r.exceptionOrigine, regle: '§3.1', prenom: null, actions: [] };
}

export function gesteDeDecision(
  entree: Entree | null | undefined, s: Sortie, intentionA: string | null, intentionB: string | null,
): { commande: string; type: TypeGeste; voie: VoieGeste } | null {
  if (entree === null || entree === undefined) return null;
  const r = sortieDuRouteurSeul(s);
  const demande = r.route !== 'exception' ? null : r.motif === 'intention_annulation_sans_flux' ? 'annulation' : r.motif === 'intention_modification_sans_flux' ? 'modification' : null;
  const numero = s.diagnostic.numeroRetenu;
  const c = numero === null ? undefined : entree.commandes[numero];
  if (demande === null || numero === null || c === undefined) return null;
  const texte = entree.messages.map((m) => m.texte).join('\n');
  const voie1 = c.emailIdentique && entree.expediteur.authentifie && !entree.expediteur.replyToDifferent && !s.diagnostic.numeroFaible;
  const conclusion = conclureGeste({
    demande, motifRouteur: r.motif, voieIdentite: voie1 ? 1 : null, intentionA, intentionB, texte, numero,
    noms: [entree.expediteur.nomAffichage, c.prenom], commandesAncrees: new Set(s.diagnostic.numerosStricts).size, lexiqueAdresse: lexiqueAdresse(texte),
    futurlog: { etat: c.etatRelu ? c.etat : null, colis: c.colise || c.etatsColis.length > 0 },
    shopify: { annulee: c.annulee, expedition: c.fulfillment, financier: c.statutFinancier ?? null, rembourse: c.remboursement || c.articleRembourse, retour: c.retourExistant },
  });
  return 'aucun' in conclusion ? null : { commande: numero, type: conclusion.type, voie: conclusion.voie };
}

// Montants : le « déjà remboursé » connu du routeur (la conclusion exige une commande sans remboursement, donc 0) ; les autres montants sont lus ensuite
// par l'appelant (lecture Shopify des montants, sous budget en ombre).
// Flux 2 (rétractation avec retour, D-F7 de h12/auto-futurlog.md) : aucune fiche. Le remboursement ne vient qu'après réception et contrôle du colis,
// à la main (docs/flux-retractation.md §4 bis), et une fiche ouverte bloquerait la clôture du dossier (store/dossiers.ts).
export function ficheDeDecision(entree: Entree | null | undefined, s: Sortie): { commande: string; regle: RegleRemboursement; montants: MontantsLus } | null {
  if (s.route === 'flux_2') return null;
  if (entree === null || entree === undefined) return null;
  const numero = s.diagnostic.numeroRetenu;
  const c = numero === null ? undefined : entree.commandes[numero];
  const conclusion = conclureRemboursement({
    texte: entree.messages.map((m) => m.texte).join('\n'), numero,
    voie1: c !== undefined && c.emailIdentique && entree.expediteur.authentifie && !entree.expediteur.replyToDifferent,
    commande: c === undefined ? null : { annulee: c.annulee, remboursement: c.remboursement, articleRembourse: c.articleRembourse, etat: c.etat, colise: c.colise, fulfillment: c.fulfillment },
  });
  return conclusion === null ? null : { ...conclusion, montants: { dejaRembourse: 0 } };
}
