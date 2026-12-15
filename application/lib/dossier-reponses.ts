// Lectures serveur du lot « Répondre » : les réponses proposées dans le sélecteur (modèles Brow.X actifs et réponses de l'équipe), le dernier message
// de la cliente et l'enquête pour « Proposer une réponse ». Lecture seule ; rien n'est envoyé ni écrit ici.
import 'server-only';
import { estAdresseBrowX } from '../../jobs/entree.ts';
import { CODES_MESSAGE } from '../../core/modeles.ts';
import type { EnqueteCodee } from '../../core/proposition.ts';
import type { MessageClient } from '../../core/enquete.ts';
import { hacherDemandeur } from '../../store/db.ts';
import type { Db } from '../../store/db.ts';
import { contenuActif } from '../../store/modeles.ts';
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
import { NOM_MODELE, decouperBloc } from './modeles.ts';

export interface ChoixReponse { cle: string; groupe: 'browx' | 'equipe'; titre: string; texte: string }

// Les neuf messages de Brow.X (version active en base, sinon fichier : le texte exact que verrait la cliente) puis les réponses de l'équipe.
// Un modèle illisible est écarté sans bloquer la page (jamais une erreur 500 sur la demande).
export async function choixReponses(db: Db): Promise<ChoixReponse[]> {
  const [browx, equipe] = await Promise.all([
    Promise.all(CODES_MESSAGE.map(async (code): Promise<ChoixReponse[]> => {
      try {
        const corps = decouperBloc(await contenuActif(db, code, DOSSIER_MODELES_APP))?.corps;
        return corps === undefined ? [] : [{ cle: `modele-${code}`, groupe: 'browx', titre: NOM_MODELE[code]!, texte: corps }];
      } catch {
        return [];
      }
    })),
    listerReponses(db).catch(() => []),
  ]);
  return [...browx.flat(), ...equipe.map((r): ChoixReponse => ({ cle: `equipe-${r.id}`, groupe: 'equipe', titre: r.titre, texte: r.texte }))];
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
