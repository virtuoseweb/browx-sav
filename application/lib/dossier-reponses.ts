// Lectures serveur du lot « Répondre » : les réponses proposées dans le sélecteur (modèles Brow.X actifs et réponses de l'équipe), le dernier message
// de la cliente et l'enquête pour « Proposer une réponse ». Lecture seule ; rien n'est envoyé ni écrit ici.
import 'server-only';
import { estAdresseBrowX } from '../../jobs/entree.ts';
import { CODES_MESSAGE, CODES_TICKET, estCodeModele } from '../../core/modeles.ts';
import type { CodeModele } from '../../core/modeles.ts';
import { FAMILLES_MODELES, MODELES_CATALOGUE } from '../../core/catalogue-modeles.ts';
import type { FamilleModele } from '../../core/catalogue-modeles.ts';
import { FLUX_DU_CODE } from '../../store/db.ts';
import { MODELE_PRODUIT_MANQUANT, enListeDeProduits, sujetEtTexte } from './modeles-futurlog.ts';
import type { ModeleFuturlog } from './modeles-futurlog.ts';
import { REPONDRE, RUBRIQUE_REPONSE } from './vocabulaire-repondre.ts';
import type { EnqueteCodee } from '../../core/proposition.ts';
import type { MessageClient } from '../../core/enquete.ts';
import { hacherDemandeur } from '../../store/db.ts';
import type { Db } from '../../store/db.ts';
import { contenuActif, contenusActifs } from '../../store/modeles.ts';
import { listerReponses } from '../../store/reponses-equipe.ts';
import { dossier, lecteurSql } from '../../store/vue-client.ts';
import { base } from './base.ts';
import { resoudreFil } from './demandes-base.ts';
import { DOSSIER_MODELES_APP } from './dossier-modeles.ts';
import { FRAICHEUR_FIL_MS, boiteSav, lireFilBrut } from './lecture-directe.ts';
import { garderFils, lireFilsGardes } from '../../store/fils-gardes.ts';
import type { FilGarde } from '../../store/fils-gardes.ts';
import type { FilGmail } from '../../connectors/gmail.ts';
import { lireEnqueteDemande } from './enquete-lue.ts';
import { CODES_CATALOGUE_EQUIPE, CODES_EQUIPE, NOM_MODELE, decouperBloc } from './modeles.ts';

export interface ChoixReponse { cle: string; groupe: 'browx' | 'equipe'; rubrique: string; titre: string; texte: string }

// Rubrique de chaque message de Brow.X : sa famille au catalogue, sinon celle de son sujet (messages du routeur hors catalogue).
const FAMILLE_DU_FLUX: Record<string, FamilleModele> = {
  flux_1: 'livraison', flux_4: 'livraison', flux_2: 'remboursement', flux_3: 'reclamation', produit_defectueux: 'reclamation',
  question_produit: 'produits', precision: 'commande',
};
const FAMILLE_DU_CODE = new Map(MODELES_CATALOGUE.map((m) => [m.code, m]));
const familleDe = (code: string): FamilleModele => FAMILLE_DU_CODE.get(code)?.famille ?? FAMILLE_DU_FLUX[FLUX_DU_CODE[code as keyof typeof FLUX_DU_CODE] ?? ''] ?? 'commande';

// Tous les messages aux clientes que l'équipe peut envoyer (ceux du routeur et du catalogue, version active en base, sinon fichier : le texte
// exact que verrait la cliente), rangés par rubrique, puis les réponses de l'équipe. Un modèle illisible est écarté sans bloquer la page.
export async function choixReponses(db: Db): Promise<ChoixReponse[]> {
  const codes = [...new Set([...CODES_EQUIPE, ...CODES_CATALOGUE_EQUIPE])] as CodeModele[];
  const [contenus, equipe] = await Promise.all([
    contenusActifs(db, codes, DOSSIER_MODELES_APP).catch(() => new Map<CodeModele, string>()),
    listerReponses(db).catch(() => []),
  ]);
  const browx = codes.flatMap((code): ChoixReponse[] => {
    const md = contenus.get(code);
    const corps = md === undefined ? undefined : decouperBloc(md)?.corps;
    return corps === undefined ? [] : [{ cle: `modele-${code}`, groupe: 'browx', rubrique: RUBRIQUE_REPONSE[familleDe(code)], titre: NOM_MODELE[code] ?? code, texte: corps }];
  });
  const ordre = (r: string) => FAMILLES_MODELES.findIndex((f) => RUBRIQUE_REPONSE[f] === r);
  browx.sort((a, b) => ordre(a.rubrique) - ordre(b.rubrique) || a.titre.localeCompare(b.titre, 'fr'));
  return [...browx, ...equipe.map((r): ChoixReponse => ({ cle: `equipe-${r.id}`, groupe: 'equipe', rubrique: REPONDRE.groupeEquipe, titre: r.titre, texte: r.texte }))];
}

// Modèles de tickets Futurlog (F1 à F9), objet et texte lus dans leur .md actif ; les relances d'abord quand on répond dans un ticket.
const TITRE_FUTURLOG: Record<string, string> = {
  F1: 'Colis immobile : réclamation', F2: 'Erreur de préparation', F3: 'Livré non reçu', F4: 'erreur de préparation', F5: 'livré non reçu', F8: 'colis immobile',
};
const CODES_FUTURLOG = MODELES_CATALOGUE.filter((m) => m.role === 'ticket').map((m) => m.code);
export async function modelesFuturlog(db: Db): Promise<ModeleFuturlog[]> {
  const codes = [...new Set([...CODES_TICKET, ...CODES_FUTURLOG])].filter(estCodeModele);
  const contenus = await contenusActifs(db, codes, DOSSIER_MODELES_APP).catch(() => new Map<CodeModele, string>());
  return codes.flatMap((code): ModeleFuturlog[] => {
    const md = contenus.get(code);
    const st = md === undefined ? null : sujetEtTexte(md);
    if (st === null) return [];
    const relance = /^Relance/i.test(st.sujet) || /^Relance Futurlog/.test(NOM_MODELE[code] ?? '');
    const nom = TITRE_FUTURLOG[code] ?? (NOM_MODELE[code] ?? code).replace(/^(Ticket|Relance) Futurlog : /, '');
    const titre = nom.charAt(0).toLocaleUpperCase('fr-FR') + nom.slice(1);
    return [{ cle: code, titre: relance && !/^relance/i.test(titre) ? `Relance : ${nom}` : titre, ...enListeDeProduits(st), relance }];
  }).concat(MODELE_PRODUIT_MANQUANT).sort((a, b) => a.titre.localeCompare(b.titre, 'fr'));
}

// Dernier message de la cliente du fil choisi (ni brouillon, ni de Brow.X, ni d'une autre adresse que celle du demandeur), lu dans Gmail à l'instant.
export async function dernierMessageDeLaCliente(dossierId: number, valeurFil: string): Promise<MessageClient | null> {
  const { db } = base();
  const vue = await dossier(lecteurSql(db), dossierId);
  if (vue === null) return null;
  const filId = resoudreFil(vue.fils, valeurFil);
  if (filId === null) return null;
  // Base d'abord (fil gardé il y a moins de FRAICHEUR_FIL_MS) ; sinon Gmail, gardé ensuite ; Gmail en échec : la dernière version gardée.
  const garde = (await lireFilsGardes(db, [filId]).catch(() => new Map<string, FilGarde>())).get(filId);
  let fil: FilGmail | null = garde !== undefined && Date.now() - garde.luLe.getTime() <= FRAICHEUR_FIL_MS ? garde.fil : null;
  if (fil === null) {
    const lu = await lireFilBrut(process.env, filId);
    if (lu.etat === 'ok') { fil = lu.valeur; await garderFils(db, [fil]); } else fil = garde?.fil ?? null;
  }
  if (fil === null) return null;
  const lu = { valeur: fil };
  const boite = boiteSav(process.env);
  const demandeur = vue.dossier.client;
  const deLaCliente = (adresse: string): boolean => {
    if (demandeur === null) return true;
    try { return hacherDemandeur(adresse) === demandeur; } catch { return true; }
  };
  const m = lu.valeur.messages
    .filter((x) => !x.labelIds.includes('DRAFT') && !x.labelIds.includes('SENT') && !(boite !== null && estAdresseBrowX(x.de.adresse.trim(), boite)) && deLaCliente(x.de.adresse))
    .sort((a, b) => b.date - a.date)[0];
  return m === undefined ? null : { objet: m.objet, texte: m.texte };
}

// Enquête à jour du dossier, en codes. Absente ou sur une autre décision que la dernière : null (le proposeur reçoit des faits vides).
export async function enqueteCodeeDuDossier(dossierId: number, maintenant: Date): Promise<Omit<EnqueteCodee, 'empreinte'> | null> {
  const l = await lireEnqueteDemande(base().db, dossierId, maintenant);
  const e = l.enquete;
  if (e === null || e.decisionId !== l.derniereDecisionId) return null;
  return { faits: [...e.faits], etat: e.etat, prochaineAction: e.prochaineAction, modeleConseille: e.modeleConseille };
}

export const modeleActif = (db: Db) => async (code: string): Promise<string | null> =>
  (CODES_MESSAGE as readonly string[]).includes(code) ? contenuActif(db, code as (typeof CODES_MESSAGE)[number], DOSSIER_MODELES_APP) : null;
