// Banc des tests du moteur de conversation (lot 3, tranche 2) : entrée typée d'un premier message, interrupteur du moteur ouvert par défaut.
// Partagé par core/route-reprise.test.ts, core/moteur.test.ts et jobs/passage-moteur.test.ts ; hors de la version du routeur (aucun fichier décisif ne l'importe).
// Données synthétiques seulement.
import type { CommandeLue, Entree, SortieClassifieur } from './route/types.ts';

export const NUMERO = '#15432';
const classifieur = (intention: SortieClassifieur['intention'], p: Partial<SortieClassifieur> = {}): SortieClassifieur => ({
  intention, sousType: null, numero: null, langue: 'fr', mixed: false, precisionRequise: null, instructionDetectee: false,
  signaux: [], articlesCites: [], passages: ['passage'], raisonSociale: null, ...p,
});
export function commandeReprise(p: Partial<CommandeLue> = {}): CommandeLue {
  return {
    numero: NUMERO, etat: 40, etatsColis: [40], carrierCode: 'CHR_STD', colise: false, ageColisageMinJO: null, ageColisageMaxJO: null,
    immobileJO: 1, changementEtatDate: true, colisSuivi: [], preuveTransporteur: null, creeeIlYaJours: 3,
    expedieeIlYaJours: 1, livreeIlYaJours: null, etatRelu: true, ecartParcelOrderLines: false, fulfillment: 'FULFILLED', retourExistant: false,
    remboursement: false, annulee: false, articleRembourse: false, commandeIncomplete: false, articleRecuEgalLigneCommandee: false, lignes: null,
    casEnregistre: false, emailIdentique: true, codePostal: null, raisonSociale: null, prenom: null, ...p,
  };
}
export interface OptionsReprise {
  intention?: SortieClassifieur['intention'];
  a?: Partial<SortieClassifieur>;
  b?: Partial<SortieClassifieur>;
  commande?: Partial<CommandeLue> | null;
  moteur?: boolean | undefined;
  entree?: (e: Entree) => void;
}
export function entreeReprise(texte: string, o: OptionsReprise = {}): Entree {
  const intention = o.intention ?? 'autre_sav';
  const passage = texte.slice(0, 30).trim();
  const e: Entree = {
    contexte: {
      maintenant: '2026-11-10T11:00:00+01:00', mode: 'a', passage: '11h', fermetureDeclaree: false, rangDansPassage: null, plafondParPassage: null,
      ticketF1: null, rebondNotreEnvoi: false, ticketF1Ouvert: false,
    },
    canal: 'email', categorie: null, objet: 'Question', messages: [{ texte, recuLe: '2026-11-10T09:00:00+01:00' }], texteMasque: '', piecesJointes: 0,
    imagesEnLigneKo: [], exclusion: null, expediteur: { adresseBrowX: false, authentifie: true, replyToDifferent: false, nomAffichage: null },
    fil: {
      etat: 'NOUVEAU', messagesSortants: 0, modeleDejaEnvoye: null, messageOrigine: null, precisionVariante: null, numeroDossier: null, dossier: null,
      validationHumaine: false, messageHumainPosterieurAValidation: false, dossierDejaTicket: false, t6Envoye: false, reponduParBrouillon: false, envoiAmbigu: null,
    },
    A: classifieur(intention, { passages: [passage], ...o.a }), B: classifieur(intention, { passages: [passage], ...o.b }),
    commandes: o.commande == null ? {} : { [NUMERO]: commandeReprise(o.commande) },
    autresCommandes: [], numerosConnusBase: [], historiqueEnvois: [], doublons: { autresFils: 0, elu: true }, corroboration: false,
  };
  if (!('moteur' in o) || o.moteur !== undefined) e.moteurActif = o.moteur ?? true;
  o.entree?.(e);
  return e;
}
