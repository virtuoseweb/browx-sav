// Liste des demandes sur une vraie base (contre-revue U4) : e-mails ignorés hors de la liste et des comptes, sujet et date lus sur les décisions du
// routeur seulement, et concordance du groupe calculé en SQL (groupeEnBase) avec sa version fonction (groupeDemande), cas par cas.
// SAV_TEST_DATABASE_URL pointe une base locale jetable déjà migrée (node store/migrer.ts) ; sans elle, ce fichier ne fait rien. Tables vidées au début.
import assert from 'node:assert/strict';
import { gestesAnciens, lireDemandesAConfirmer, nombreDemandesAConfirmer } from './a-confirmer.ts';
import { after, before, describe, it } from 'node:test';
import { sql } from 'drizzle-orm';
import { cleSujetDuDossier, ligneGmail } from './demandes.ts';
import { ouvrir } from '../../store/db.ts';
import { marquerTraitee } from '../../store/traitement.ts';
import type { Base } from '../../store/db.ts';
import { CLE_MAIN_PRISE, empreinteFil } from '../../store/reglages.ts';
import * as s from '../../store/schema.ts';
import { ajouterNote, notesDuDossier, retirerNote } from '../../store/notes-dossiers.ts';
import { nombreAValider } from '../../store/remboursements.ts';
import { attendLaCliente, fichesEnAttenteDeLaCliente } from './remboursements-attente.ts';
import { garderFils } from '../../store/fils-gardes.ts';
import { garderAvis } from '../../store/avis-pieces.ts';
import { garderLecture } from '../../store/lectures-gardees.ts';
import { ticketsManuels } from '../../store/schema-fils.ts';
import { sousCategories } from '../../store/schema-sous-categories.ts';
import { routesOmbre } from '../../store/schema-ombre.ts';
import {
  suiteApresClotureEnBase,
  attendFuturlogEnBase, futurlogARepondu, gesteEnAttenteEnBase, merciEnDernierEnBase, repondueAvantLectureEnBase, serviceARepondu, futurlogDepuisEnBase, closeEnBase, derniereDecisionAttenteEnBase, ombreTraiteEnBase, serviceEnvoiDepuisEnBase, ticketServiceEnBase, traitementsDesDemandes, reponsePrevueEnAttenteEnBase, compterAVousDeRepondre, compterDemandes, decisionsLuesDesDossiers, derniereMarqueeEnBase, exceptionEnAttenteEnBase, faitsDeLaDemande, groupeDemande, groupeEnBase,
  envoiIncertainEnBase, gesteGroupe, lireDemandes, priseEnBase, repondueDansGmailEnBase, reponseDepuisEnBase, requeteAVousAccueil,
} from './demandes-base.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const MAINTENANT = new Date('2026-11-13T14:00:00Z');
const h = (heures: number) => new Date(MAINTENANT.getTime() - heures * 3_600_000);

let base: Base;
const ids: Record<string, number> = {};
const dec: Record<string, number> = {};

describe('liste des demandes en base (contre-revue U4)', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  before(async () => {
    base = ouvrir(URL_BASE!);
    await base.sql`truncate passages, fils, decisions, envois, envois_manuels, tickets, brouillons, alertes, dossiers, dossiers_fils, exceptions_traitees, journal_reglages, tickets_manuels, tickets_portail restart identity cascade`;
    const db = base.db;
    const [p] = await db.insert(s.passages).values({ statut: 'reussi', mode: 'brouillon', debut: h(50), fin: h(50), comptes: {} }).returning();
    let n = 0;
    const dossier = async (nom: string, o: { flux?: string; maj?: Date; etat?: string; humain?: boolean; auteur?: { qui: 'cliente' | 'equipe' | 'service'; le: Date; releve?: Date } } = {}) => {
      n += 1;
      const filId = `fil-${n}`;
      await db.insert(s.fils).values({ id: filId, etat: o.humain ? 'HUMAIN' : 'AUTO', dernierAuteur: o.auteur?.qui ?? null, dernierMessageLe: o.auteur?.le ?? null,
        dernierAuteurReleveLe: o.auteur ? (o.auteur.releve ?? MAINTENANT) : null });
      const [d] = await db.insert(s.dossiers).values({ etat: (o.etat ?? 'AUTO') as 'AUTO', flux: o.flux ?? null, ouvertLe: h(48), majLe: o.maj ?? h(1) }).returning();
      await db.insert(s.dossiersFils).values({ dossierId: d!.id, filId });
      ids[nom] = d!.id;
      return { id: d!.id, filId };
    };
    const decision = async (d: { id: number; filId: string }, o: { message: string; version?: string; motif: string; le: Date; a?: string | null; b?: string | null; formulaire?: string | null; jour?: typeof s.decisions.$inferInsert['route'] }) => {
      const [x] = await db.insert(s.decisions).values({
        passageId: p!.id, filId: d.filId, messageGmail: o.message, versionRouteur: o.version ?? 'v-test', route: o.jour ?? 'aucune_action', routeAujourdhui: o.jour ?? 'aucune_action',
        codeMessage: null, actions: [], motif: o.motif, regle: '§test', urgente: false, intentionA: o.a ?? null, intentionB: o.b ?? null, categorieFormulaire: o.formulaire ?? null, dossierId: d.id, decideLe: o.le,
      }).returning();
      return x!.id;
    };
    // Publicité : une seule décision, exclusion du routeur.
    const spam = await dossier('spam');
    await decision(spam, { message: 'm-spam', motif: 'exclusion_spam', le: h(2) });
    // Produit défectueux puis une exception de l'exécuteur (message `manuel:`) : le sujet et la date restent ceux du message de la cliente.
    const pd = await dossier('produitDefectueux', { maj: h(0.5), etat: 'NOUVEAU' });
    await decision(pd, { message: 'm-pd', motif: 'formulaire_non_conforme', le: h(5), a: 'produit_defectueux' });
    await decision(pd, { message: 'manuel:42', motif: 'envoi_manuel_echec', le: h(0.5), jour: 'exception' });
    // Exception en attente.
    const ex = await dossier('exception');
    await decision(ex, { message: 'm-ex', motif: 'formulaire_non_conforme', le: h(3), a: 'facture', jour: 'exception' });
    // Prise par l'équipe, rien de parti depuis.
    const pr = await dossier('prise', { humain: true });
    await decision(pr, { message: 'm-pr', motif: 'formulaire_non_conforme', le: h(4), a: 'suivi_colis' });
    await db.insert(s.journalReglages).values({ auteur: 'equipe@example.test', cle: CLE_MAIN_PRISE, avant: 'AUTO', apres: 'HUMAIN', motif: `fil ${empreinteFil(pr.filId)}` });
    // Prise par l'équipe puis réponse partie : la cliente attend, rien à répondre.
    const pp = await dossier('priseRepondue', { humain: true });
    await decision(pp, { message: 'm-pp', motif: 'formulaire_non_conforme', le: h(6), a: 'suivi_colis' });
    await db.insert(s.journalReglages).values({ auteur: 'equipe@example.test', cle: CLE_MAIN_PRISE, avant: 'AUTO', apres: 'HUMAIN', motif: `fil ${empreinteFil(pp.filId)}` });
    await db.insert(s.envoisManuels).values({
      filId: pp.filId, dossierId: pp.id, auteur: 'equipe@example.test', messageGmail: 'm-pp', demandeurHache: 'h', empreinte: 'e', messageId: '<pp@example.test>', statut: 'envoye', creeLe: h(5), envoyeLe: h(5),
    });
    // Exception marquée « C'est réglé ».
    const rg = await dossier('reglee');
    const dr = await decision(rg, { message: 'm-rg', motif: 'formulaire_non_conforme', le: h(7), a: 'facture', jour: 'exception' });
    await db.insert(s.exceptionsTraitees).values({ decisionId: dr, traiteePar: 'equipe@example.test', traiteeLe: h(6) });
    // Deux exceptions sur une même demande, pour « C'est réglé » groupé.
    const dx = await dossier('deuxExceptions');
    dec.exA = await decision(dx, { message: 'm-xa', motif: 'formulaire_non_conforme', le: h(9), a: 'facture', jour: 'exception' });
    dec.exB = await decision(dx, { message: 'm-xb', motif: 'formulaire_non_conforme', le: h(8.5), a: 'facture', jour: 'exception' });
    dec.pasException = await decision(dx, { message: 'm-xc', motif: 'formulaire_non_conforme', le: h(9.5), a: 'facture' });
    // Exception laissée, puis une réponse de l'équipe d'issue inconnue (ambigu) : personne ne sait si elle est partie, la demande reste « À vous ».
    const am = await dossier('envoiIncertain');
    await decision(am, { message: 'm-am', motif: 'formulaire_non_conforme', le: h(3.5), a: 'modification', jour: 'exception' });
    await db.insert(s.envoisManuels).values({
      filId: am.filId, dossierId: am.id, auteur: 'equipe@example.test', messageGmail: 'm-am', demandeurHache: 'h', empreinte: 'e', messageId: '<am@example.test>', statut: 'ambigu', creeLe: h(2),
    });
    // Lot E1 : exception, puis l'équipe a répondu dans Gmail (dernier message du fil, après la décision) : la cliente attend, « Le service s'en occupe ».
    const rg1 = await dossier('reponseGmail', { auteur: { qui: 'equipe', le: h(2) } });
    await decision(rg1, { message: 'm-g1', motif: 'formulaire_non_conforme', le: h(3), a: 'facture', jour: 'exception' });
    // Réponse tapée dans Gmail AVANT que le passage lise le message (datée avant decide_le, l'heure de lecture), sur le fil de la décision : elle
    // compte (arbitrage S2), « Le service s'en occupe ».
    const rg2 = await dossier('reponseGmailAvant', { auteur: { qui: 'equipe', le: h(4) } });
    await decision(rg2, { message: 'm-g2', motif: 'formulaire_non_conforme', le: h(3), a: 'facture', jour: 'exception' });
    // Deux fils : la dernière décision est sur le fil répondu dans Gmail ; l'autre fil a un message de la cliente postérieur à la réponse (« À vous »),
    // ou antérieur (« Le service s'en occupe »). DEJA-REPONDU-1223 : une réponse sur un autre fil que celui de la dernière décision compte
    // aussi, si elle est postérieure au dernier message de la cliente partout (reponseAutreFil ; reponseAutreFilAvant : elle a réécrit après, « À vous »).
    const autreFil = async (d: { id: number }, qui: 'cliente' | 'equipe' | 'service' | 'inconnu', le: Date | null) => {
      n += 1;
      const filId = `fil-${n}`;
      await db.insert(s.fils).values({ id: filId, etat: 'AUTO', dernierAuteur: qui, dernierMessageLe: le, dernierAuteurReleveLe: MAINTENANT });
      await db.insert(s.dossiersFils).values({ dossierId: d.id, filId });
      return { id: d.id, filId };
    };
    for (const [nom, clienteLe] of [['autreFilClienteApres', h(2)], ['autreFilClienteAvant', h(3.5)]] as const) {
      const d1 = await dossier(nom, { auteur: { qui: 'equipe', le: h(3) } });
      const d2 = await autreFil(d1, 'cliente', clienteLe);
      await decision(d2, { message: `m-${nom}-2`, motif: 'formulaire_non_conforme', le: h(5), a: 'facture', jour: 'exception' });
      await decision(d1, { message: `m-${nom}-1`, motif: 'formulaire_non_conforme', le: h(4), a: 'facture', jour: 'exception' });
    }
    // Un envoi du service postérieur sur l'autre fil n'est pas un message de la cliente : la réponse Gmail compte toujours.
    const sa = await dossier('autreFilServiceApres', { auteur: { qui: 'equipe', le: h(3) } });
    const sa2 = await autreFil(sa, 'service', h(2));
    await decision(sa2, { message: 'm-sa-2', motif: 'formulaire_non_conforme', le: h(5), a: 'facture', jour: 'exception' });
    await decision(sa, { message: 'm-sa-1', motif: 'formulaire_non_conforme', le: h(4), a: 'facture', jour: 'exception' });
    // Auteur périmé : relevé AVANT la dernière décision (aucune lecture du fil depuis) : « À vous ».
    const rv = await dossier('auteurPerime', { auteur: { qui: 'equipe', le: h(4), releve: h(3.5) } });
    await decision(rv, { message: 'm-rv', motif: 'formulaire_non_conforme', le: h(3), a: 'facture', jour: 'exception' });
    // Dernière décision sans lecture du fil : motif lecture_impossible, ou message `fil:` (fil jamais lu) : « À vous », même relevé après.
    const li = await dossier('lectureImpossible', { auteur: { qui: 'equipe', le: h(4) } });
    await decision(li, { message: 'm-li', motif: 'lecture_impossible', le: h(3), jour: 'exception' });
    const mf = await dossier('messageFil', { auteur: { qui: 'equipe', le: h(4) } });
    await decision(mf, { message: 'fil:fil-x:1', motif: 'formulaire_non_conforme', le: h(3), jour: 'exception' });
    // Un autre fil d'auteur inconnu, non daté : « À vous » (jamais une sortie sur un auteur incertain).
    const ai = await dossier('autreFilInconnu', { auteur: { qui: 'equipe', le: h(3) } });
    await autreFil(ai, 'inconnu', null);
    await decision(ai, { message: 'm-ai', motif: 'formulaire_non_conforme', le: h(4), a: 'facture', jour: 'exception' });
    const ra = await dossier('reponseAutreFil', { auteur: { qui: 'equipe', le: h(1) } });
    await decision(ra, { message: 'm-ra-1', motif: 'formulaire_non_conforme', le: h(5), a: 'facture', jour: 'exception' });
    const ra2 = await autreFil(ra, 'cliente', h(2.5));
    await decision(ra2, { message: 'm-ra-2', motif: 'formulaire_non_conforme', le: h(2), a: 'facture', jour: 'exception' });
    const rav = await dossier('reponseAutreFilAvant', { auteur: { qui: 'equipe', le: h(3) } });
    await decision(rav, { message: 'm-rav-1', motif: 'formulaire_non_conforme', le: h(5), a: 'facture', jour: 'exception' });
    const rav2 = await autreFil(rav, 'cliente', h(2.5));
    await decision(rav2, { message: 'm-rav-2', motif: 'formulaire_non_conforme', le: h(2), a: 'facture', jour: 'exception' });
    // Le service a envoyé une réponse d'attente sur le fil décidé APRÈS la réponse de l'équipe dans l'autre conversation : celle-ci ne la vaut pas, « À vous ».
    const rat = await dossier('reponseAutreFilAttente', { auteur: { qui: 'equipe', le: h(4) } });
    await decision(rat, { message: 'm-rat-1', motif: 'formulaire_non_conforme', le: h(6), a: 'facture', jour: 'exception' });
    const rat2 = await autreFil(rat, 'service', h(1.5));
    await decision(rat2, { message: 'm-rat-2', motif: 'formulaire_non_conforme', le: h(2), a: 'facture', jour: 'exception' });
    // DEJA-REPONDU-1223 (dossier 429) : l'équipe répond depuis l'application, puis la reprise décide de nouveau le MÊME message : la réponse compte toujours.
    // Un message neuf de la cliente après la réponse la ramène « À vous » (repriseNouveauMessage).
    for (const [nom, message2] of [['repriseDejaRepondue', 'm-rdr'], ['repriseNouveauMessage', 'm-rnm-2']] as const) {
      const rp = await dossier(nom, { humain: true, auteur: nom === 'repriseDejaRepondue' ? { qui: 'service', le: h(3) } : { qui: 'cliente', le: h(2) } });
      const m1 = nom === 'repriseDejaRepondue' ? 'm-rdr' : 'm-rnm-1';
      await decision(rp, { message: m1, motif: 'fil_humain', le: h(6), jour: 'exception' });
      await db.insert(s.envoisManuels).values({
        filId: rp.filId, dossierId: rp.id, auteur: 'equipe@example.test', messageGmail: m1, demandeurHache: 'h', empreinte: 'e', messageId: `<${nom}@example.test>`, statut: 'envoye', creeLe: h(3), envoyeLe: h(3),
      });
      await decision(rp, { message: message2, version: 'v-test+reprise2', motif: 'fil_humain', le: h(1), jour: 'exception' });
    }
    // Un envoi du service en dernier (code `service`) n'est pas une réponse tapée dans Gmail : la règle d'avant le lot s'applique (« À vous »).
    const rg3 = await dossier('dernierService', { auteur: { qui: 'service', le: h(2) } });
    await decision(rg3, { message: 'm-g3', motif: 'formulaire_non_conforme', le: h(3), a: 'facture', jour: 'exception' });
    // Envoi d'issue inconnue puis réponse dans Gmail : l'envoi incertain garde la priorité.
    const rg4 = await dossier('incertainPuisGmail', { auteur: { qui: 'equipe', le: h(1) } });
    await decision(rg4, { message: 'm-g4', motif: 'formulaire_non_conforme', le: h(3), a: 'facture', jour: 'exception' });
    await db.insert(s.envoisManuels).values({
      filId: rg4.filId, dossierId: rg4.id, auteur: 'equipe@example.test', messageGmail: 'm-g4', demandeurHache: 'h', empreinte: 'e', messageId: '<g4@example.test>', statut: 'ambigu', creeLe: h(2),
    });
    // Prise par « Je m'en occupe », puis réponse tapée dans Gmail : la cliente attend, comme après une réponse de l'application.
    const rg5 = await dossier('priseGmail', { humain: true, auteur: { qui: 'equipe', le: h(2) } });
    await decision(rg5, { message: 'm-g5', motif: 'formulaire_non_conforme', le: h(4), a: 'suivi_colis' });
    await db.insert(s.journalReglages).values({ auteur: 'equipe@example.test', cle: CLE_MAIN_PRISE, avant: 'AUTO', apres: 'HUMAIN', motif: `fil ${empreinteFil(rg5.filId)}` });
    // Lot L0 : fil HUMAIN (l'équipe a répondu dans Gmail avant), puis la cliente a récrit : « À vous », la cliente attend ; la réponse de l'équipe en dernier : non.
    const hc = await dossier('humainCliente', { humain: true, auteur: { qui: 'cliente', le: h(1) } });
    await decision(hc, { message: 'm-hc1', motif: 'formulaire_non_conforme', le: h(6), a: 'suivi_colis' });
    await decision(hc, { message: 'm-hc2', motif: 'fil_humain', le: h(2), jour: 'exception' });
    // Même situation, mais l'exception a été marquée « C'est réglé » : la demande est « Réglée », la page ne doit plus dire « à vous de répondre ».
    const hr = await dossier('humainClienteReglee', { humain: true, auteur: { qui: 'cliente', le: h(1) } });
    const dhr = await decision(hr, { message: 'm-hr1', motif: 'fil_humain', le: h(2), jour: 'exception' });
    await db.insert(s.exceptionsTraitees).values({ decisionId: dhr, traiteePar: 'equipe@example.test', traiteeLe: h(1) });
    const he = await dossier('humainEquipe', { humain: true, auteur: { qui: 'equipe', le: h(1) } });
    await decision(he, { message: 'm-he1', motif: 'formulaire_non_conforme', le: h(6), a: 'suivi_colis' });
    await decision(he, { message: 'm-he2', motif: 'fil_humain', le: h(2), jour: 'exception' });
    // Lot L0 : décision classification_absente (B seule, « point relais ») : le sujet est la catégorie du formulaire, pas cette lecture.
    const pa = await dossier('lecturePanne');
    await decision(pa, { message: 'm-pa1', motif: 'formulaire_non_conforme', le: h(6), formulaire: 'Retour / Remboursement' });
    await decision(pa, { message: 'm-pa2', motif: 'classification_absente', le: h(5), b: 'suivi_colis', formulaire: 'Retour / Remboursement', jour: 'exception' });
    const pb = await dossier('lecturePanneSeule');
    await decision(pb, { message: 'm-pb', motif: 'classification_absente', le: h(5), b: 'suivi_colis', jour: 'exception' });
    const pc = await dossier('lectureDivergente');
    await decision(pc, { message: 'm-pc', motif: 'divergence_ab', le: h(5), a: 'suivi_colis', b: 'facture', formulaire: 'Retour / Remboursement', jour: 'exception' });
    // Lot R1 : le routeur a orienté la demande vers une réponse (route_aujourdhui = flux_* ou modele_brow_x, ni exception ni aucune_action).
    // En mode envoi la ligne envois `planifie` naît juste après la décision (jobs/actions.ts planifier) ; en ombre ou brouillon, aucune ligne.
    const envoi = async (d: { id: number; filId: string }, decisionId: number, nom: string, statut: 'planifie' | 'annule' | 'echec', cree: Date) => {
      await db.insert(s.envois).values({ passageId: p!.id, decisionId, filId: d.filId, messageGmail: `m-${nom}`, codeMessage: 'T1' as never, modele: 'm.md', messageId: `<${nom}@example.test>`, statut, dossierId: d.id, creeLe: cree });
    };
    const brow = await dossier('r1Brow');
    await decision(brow, { message: 'm-r1b', motif: 'suivi_reconnu', le: h(3), a: 'suivi_colis', jour: 'modele_brow_x' });
    const flux = await dossier('r1Flux');
    await decision(flux, { message: 'm-r1f', motif: 'suivi_reconnu', le: h(3), a: 'suivi_colis', jour: 'flux_1_A2' });
    const pl = await dossier('r1Planifie');
    await envoi(pl, await decision(pl, { message: 'm-r1p', motif: 'suivi_reconnu', le: h(3), a: 'suivi_colis', jour: 'flux_1_A2' }), 'r1p', 'planifie', h(2.9));
    const an = await dossier('r1Annule');
    await envoi(an, await decision(an, { message: 'm-r1a', motif: 'suivi_reconnu', le: h(3), a: 'suivi_colis', jour: 'flux_1_A2' }), 'r1a', 'annule', h(2.9));
    const ec = await dossier('r1Echec');
    await envoi(ec, await decision(ec, { message: 'm-r1e', motif: 'suivi_reconnu', le: h(3), a: 'suivi_colis', jour: 'flux_1_A2' }), 'r1e', 'echec', h(2.9));
    // Un envoi planifié AVANT la décision (celle d'un message plus ancien) n'est pas la réponse à la dernière.
    const vi = await dossier('r1Vieux');
    const dvi = await decision(vi, { message: 'm-r1v', motif: 'suivi_reconnu', le: h(3), a: 'suivi_colis', jour: 'flux_1_A2' });
    await envoi(vi, dvi, 'r1v', 'planifie', h(4));
    // Réponse manuelle de l'application après la décision : la cliente attend.
    const rm = await dossier('r1Manuelle');
    await decision(rm, { message: 'm-r1m', motif: 'suivi_reconnu', le: h(3), a: 'suivi_colis', jour: 'modele_brow_x' });
    await db.insert(s.envoisManuels).values({
      filId: rm.filId, dossierId: rm.id, auteur: 'equipe@example.test', messageGmail: 'm-r1m', demandeurHache: 'h', empreinte: 'e', messageId: '<r1m@example.test>', statut: 'envoye', creeLe: h(2), envoyeLe: h(2),
    });
    // Réponse tapée dans Gmail après la décision (auteur equipe relevé après) : la cliente attend.
    const rgm = await dossier('r1Gmail', { auteur: { qui: 'equipe', le: h(2) } });
    await decision(rgm, { message: 'm-r1g', motif: 'suivi_reconnu', le: h(3), a: 'suivi_colis', jour: 'flux_1_A2' });
    // Close depuis plus de 30 jours : Réglées passe avant.
    const cl = await dossier('r1Close', { maj: h(31 * 24) });
    await decision(cl, { message: 'm-r1c', motif: 'suivi_reconnu', le: h(31 * 24), a: 'suivi_colis', jour: 'flux_1_A2' });
    // Redécidée : seule la dernière décision du routeur compte (ici aucune_action) ; une exception de l'exécuteur n'est pas une décision du routeur.
    const rd = await dossier('r1Redecide');
    await decision(rd, { message: 'm-r1d1', motif: 'suivi_reconnu', le: h(5), a: 'suivi_colis', jour: 'flux_1_A2' });
    await decision(rd, { message: 'm-r1d2', motif: 'formulaire_non_conforme', le: h(4), a: 'suivi_colis' });
    // Ordinaire, traitée par le service, état du fil encore NOUVEAU.
    const sv = await dossier('service', { flux: 'flux_2', etat: 'NOUVEAU' });
    await decision(sv, { message: 'm-sv', motif: 'formulaire_non_conforme', le: h(8), a: 'suivi_colis' });
    // Lot « Demandes justes » : ce que le service a traité, ou aurait traité seul. Une décision `fil_humain` (exception) dont l'équipe a répondu dans Gmail, et la
    // ligne d'ombre qui dit ce que le routeur aurait fait avant cette réponse.
    const ombre = async (nom: string, o: { route: typeof s.decisions.$inferInsert['route']; code?: 'T3' | null; meme?: boolean; auteur?: 'equipe' | 'cliente' }) => {
      const d = await dossier(nom, { auteur: { qui: o.auteur ?? 'equipe', le: h(2) } });
      const id = await decision(d, { message: `m-${nom}`, motif: 'fil_humain', le: h(3), a: 'suivi_colis', jour: 'exception' });
      await db.insert(routesOmbre).values({
        decisionId: id, filId: d.filId, messageGmail: `m-${nom}`, memeMessage: o.meme ?? true, versionDecision: 'v-test', versionOmbre: 'v-ombre', passageId: p!.id, route: o.route,
        routeAujourdhui: o.route, codeMessage: o.code ?? null, motif: 'suivi_reconnu', regle: '§test', sansClassifieur: true, source: 'chaine',
      });
      return { d, id };
    };
    await ombre('ombreModele', { route: 'modele_brow_x', code: 'T3' });
    await ombre('ombreLaisse', { route: 'exception' });
    await ombre('ombreRecrit', { route: 'modele_brow_x', code: 'T3', meme: false });
    // Ombre qui choisit un modèle, mais la cliente attend encore une réponse (rien tapé) : « À vous de répondre » (l'ombre ne change pas la référence).
    await ombre('ombreSansReponse', { route: 'modele_brow_x', code: 'T3', auteur: 'cliente' });
    // Une réponse du SERVICE partie après la décision (statut envoye) : traitée par le service, avec la date d'envoi.
    const se = await dossier('serviceEnvoye');
    await envoi(se, await decision(se, { message: 'm-se', motif: 'suivi_reconnu', le: h(3), a: 'suivi_colis', jour: 'flux_1_A2' }), 'se', 'planifie', h(2.9));
    await db.update(s.envois).set({ statut: 'envoye', envoyeLe: h(2.8) }).where(sql`"message_gmail" = 'm-se'`);
    // Une réclamation Futurlog ouverte par le service, puis l'équipe a répondu dans Gmail : traitée par le service.
    const tk = await dossier('ticketService', { auteur: { qui: 'equipe', le: h(2) } });
    const dtk = await decision(tk, { message: 'm-tk', motif: 'colis_immobile_reclamation', le: h(3), a: 'suivi_colis' });
    await db.insert(s.tickets).values({ passageId: p!.id, decisionId: dtk, commande: '#10001', codeAction: 'F1', statut: 'cree', dossierId: tk.id });
    // Une réponse du service ANNULÉE, puis l'équipe a répondu dans Gmail : le service n'a rien traité, la cliente attend.
    const sn = await dossier('serviceAnnule', { auteur: { qui: 'equipe', le: h(2) } });
    await envoi(sn, await decision(sn, { message: 'm-sn', motif: 'suivi_reconnu', le: h(3), a: 'suivi_colis' }), 'sn', 'annule', h(2.9));
    // Une notification sans demande, rien d'autre : « Autres demandes ».
    const nt = await dossier('notification');
    await decision(nt, { message: 'm-nt', motif: 'notification', le: h(6) });
    // Dates (lot « Demandes justes ») : date Gmail du dernier message de la cliente quand l'auteur relevé est frais, sinon l'heure de lecture.
    const dg = await dossier('dateGmail', { auteur: { qui: 'cliente', le: h(10) } });
    await decision(dg, { message: 'm-dg', motif: 'formulaire_non_conforme', le: h(3) });
    const dp = await dossier('datePerimee', { auteur: { qui: 'cliente', le: h(10), releve: h(5) } });
    await decision(dp, { message: 'm-dp', motif: 'formulaire_non_conforme', le: h(3) });
    const de = await dossier('dateEquipe', { auteur: { qui: 'equipe', le: h(10) } });
    await decision(de, { message: 'm-de', motif: 'formulaire_non_conforme', le: h(3) });
    // Contre-revue : une ombre calculée sur un message PLUS ANCIEN ne dit rien du message d'aujourd'hui. Première décision `fil_humain` (ombre « modèle T3 »), puis la
    // cliente réécrit (nouvelle exception) et l'équipe répond dans Gmail : la demande attend la cliente, le service n'a rien « aurait traité » de ce message-ci.
    const oa = await dossier('ombreAncienne', { auteur: { qui: 'equipe', le: h(4) } });
    const doa = await decision(oa, { message: 'm-oa1', motif: 'fil_humain', le: h(40), a: 'suivi_colis', jour: 'exception' });
    await db.insert(routesOmbre).values({
      decisionId: doa, filId: oa.filId, messageGmail: 'm-oa1', memeMessage: true, versionDecision: 'v-test', versionOmbre: 'v-ombre', passageId: p!.id, route: 'modele_brow_x',
      routeAujourdhui: 'modele_brow_x', codeMessage: 'T3', motif: 'suivi_reconnu', regle: '§test', sansClassifieur: true, source: 'chaine',
    });
    await decision(oa, { message: 'm-oa2', motif: 'formulaire_non_conforme', le: h(5), a: 'facture', jour: 'exception' });
    // Deux conversations : la date Gmail d'une conversation ancienne (fraîche) ne se fait pas passer pour le dernier message, lu sur l'autre conversation sans date.
    const df = await dossier('deuxFils', { auteur: { qui: 'cliente', le: h(20) } });
    await db.insert(s.fils).values({ id: 'fil-deux-b', etat: 'AUTO' });
    await db.insert(s.dossiersFils).values({ dossierId: df.id, filId: 'fil-deux-b' });
    await decision({ id: df.id, filId: 'fil-deux-b' }, { message: 'm-df', motif: 'formulaire_non_conforme', le: h(2) });
    // Détail de « Autre » : message trop court (motif seul), « Autre » classé par l'IA, et une décision du routeur plus ancienne que l'exception de l'exécuteur.
    const court = await dossier('autreCourt');
    await decision(court, { message: 'm-court', motif: 'moins_de_3_mots', le: h(8), jour: 'exception' });
    const demarchage = await dossier('autreDemarchage');
    const dd = await decision(demarchage, { message: 'm-demarchage', motif: 'intention_hors_perimetre_sans_flux', le: h(9), a: 'autre_sav', jour: 'exception' });
    await db.insert(sousCategories).values({ decisionId: dd, source: 'ia', sousCategorie: 'demarchage_commercial', modele: 'claude-haiku-5-5', tokensEntree: 10, tokensSortie: 2 });
  });
  after(async () => { await base?.fermer(); });

  it('détail de « Autre » : la liste dit la sous-catégorie (ligne en base, sinon motif), sans changer la clé de sujet ni le filtre', async () => {
    const { lignes } = await lireDemandes(base.db, 'aVous', null, MAINTENANT, 1);
    assert.deepEqual(lignes.find((l) => l.id === ids.autreCourt)!.sousCategorie, { sousCategorie: 'message_court', intention: null });
    assert.deepEqual(lignes.find((l) => l.id === ids.autreDemarchage)!.sousCategorie, { sousCategorie: 'demarchage_commercial', intention: null });
    assert.equal(lignes.find((l) => l.id === ids.autreDemarchage)!.sujet, 'autre_sav', 'la clé de sujet reste celle de l\'intention');
    assert.deepEqual(lignes.find((l) => l.id === ids.exception)!.sousCategorie, { sousCategorie: null, intention: null }, 'un sujet précis : pas de détail');
    const { lignes: filtrees } = await lireDemandes(base.db, 'aVous', 'autre', MAINTENANT, 1);
    assert.ok(filtrees.some((l) => l.id === ids.autreDemarchage) && filtrees.some((l) => l.id === ids.autreCourt), 'le filtre « Autre » les trouve encore');
  });

  it('lot L0 : « la cliente a écrit en dernier » : la liste (À vous) et la page disent le même fait ; la réponse de l\'équipe en dernier, non', async () => {
    const f = (nom: string) => faitsDeLaDemande(base.db, ids[nom]!, MAINTENANT);
    const hc = (await f('humainCliente'))!;
    assert.equal(hc.groupe, 'aVous');
    assert.equal(hc.clienteApresHumain, true);
    assert.equal(hc.clienteAttend, true);
    const aVous = await lireDemandes(base.db, 'aVous', null, MAINTENANT, 1);
    assert.ok(aVous.lignes.some((l) => l.id === ids.humainCliente), 'la liste range cette demande « À vous de répondre »');
    // Le fait de la page porte le groupe : une demande réglée (ou traitée) dont un fil HUMAIN se termine par la cliente ne dit pas « à vous de répondre ».
    const hr = (await f('humainClienteReglee'))!;
    assert.equal(hr.groupe, 'reglees');
    assert.equal(ligneGmail({ priseParVous: false, tousHumains: true, groupe: hr.groupe, clienteApresHumain: hr.clienteApresHumain, reponseGmail: null })?.marque, 'gmail');
    assert.equal(ligneGmail({ priseParVous: false, tousHumains: true, groupe: hc.groupe, clienteApresHumain: hc.clienteApresHumain, reponseGmail: null })?.marque, 'cliente-apres');
    const he = (await f('humainEquipe'))!;
    assert.deepEqual([he.groupe, he.clienteApresHumain, he.clienteAttend], ['attente', false, false]);
    // Un fil AUTO dont la cliente a écrit en dernier attend aussi, mais n'est pas « HUMAIN » : l'en-tête ne change pas.
    const auto = (await f('exception'))!;
    assert.equal(auto.clienteApresHumain, false);
    // Une réponse de l'équipe partie depuis la dernière décision : la cliente n'attend plus.
    assert.equal((await f('priseRepondue'))!.clienteAttend, false);
  });
  it('lot L0 : sujet, une lecture issue de classification_absente n\'est jamais retenue (SQL et fonction)', async () => {
    const lues = await decisionsLuesDesDossiers(base.db, [ids.lecturePanne!, ids.lecturePanneSeule!, ids.lectureDivergente!]);
    const dit = async (nom: string) => ({ sql: (await faitsDeLaDemande(base.db, ids[nom]!, MAINTENANT))!.sujet, fonction: cleSujetDuDossier(null, lues.get(ids[nom]!) ?? []) });
    assert.deepEqual(await dit('lecturePanne'), { sql: 'retractation', fonction: 'retractation' }, 'le formulaire passe devant la lecture B de la panne');
    assert.deepEqual(await dit('lecturePanneSeule'), { sql: null, fonction: null }, 'aucune autre source : jamais la lecture en panne');
    assert.deepEqual(await dit('lectureDivergente'), { sql: 'suivi_colis', fonction: 'suivi_colis' }, 'témoin : un autre motif garde sa lecture');
  });
  it('les e-mails ignorés ne sont ni listés ni comptés ; leur page reste lisible (drapeau, pas de 404)', async () => {
    const toutes = [];
    for (const g of ['aVous', 'aConfirmer', 'futurlog', 'attente', 'traitees', 'reglees', 'autre'] as const) toutes.push(...(await lireDemandes(base.db, g, null, MAINTENANT, 1)).lignes.map((l) => l.id));
    assert.ok(!toutes.includes(ids.spam!));
    const comptes = await compterDemandes(base.db, null, MAINTENANT);
    // SERVICE-A-REPONDU-1225 : un seul groupe par demande ; l'onglet du service s'ajoute aux autres, son compte est celui de sa liste, et toute demande où un e-mail est parti y est.
    const unSeul = await base.db.select({ id: s.dossiers.id, g: groupeEnBase(MAINTENANT) }).from(s.dossiers).where(sql`"dossiers"."id" <> ${ids.spam!}`);
    const { traitees, ...autres } = comptes;
    assert.equal(Object.values(autres).reduce((a, n) => a + n, 0) + unSeul.filter((l) => l.g === 'traitees').length, unSeul.length, 'chaque demande dans un seul groupe');
    const ecrites = (await base.db.selectDistinct({ id: s.envois.dossierId }).from(s.envois).where(sql`${s.envois.statut} = 'envoye'`)).map((l) => l.id!);
    const listees = (await lireDemandes(base.db, 'traitees', null, MAINTENANT, 1)).lignes.map((l) => l.id);
    assert.equal(traitees, listees.length);
    for (const id of ecrites) assert.ok(listees.includes(id), `demande ${id} : le service y a écrit`);
    assert.deepEqual(await faitsDeLaDemande(base.db, ids.spam!, MAINTENANT).then((f) => f?.exclue), true);
  });

  it('sujet et date : la décision de l\'exécuteur des envois ne compte pas', async () => {
    const { lignes } = await lireDemandes(base.db, 'aVous', null, MAINTENANT, 1);
    const pd = lignes.find((l) => l.id === ids.produitDefectueux)!;
    assert.equal(pd.sujet, 'produit_defectueux');
    assert.equal(pd.recuLe.toISOString(), h(5).toISOString(), 'date du dernier message lu, pas de l\'exception de l\'exécuteur ni de maj_le');
    assert.equal((await faitsDeLaDemande(base.db, ids.produitDefectueux!, MAINTENANT))?.sujet, 'produit_defectueux');
    const { lignes: service } = await lireDemandes(base.db, 'autre', null, MAINTENANT, 1);
    assert.equal(service.find((l) => l.id === ids.service)?.sujet, 'retractation', 'le flux de la réponse d\'abord (règle partagée avec U5)');
  });

  it('groupe : la fonction et le SQL disent la même chose, demande par demande ; le compte « À vous » est celui de la liste', async () => {
    const lignes = await base.db.select({
      id: s.dossiers.id, groupe: groupeEnBase(MAINTENANT), exceptionEnAttente: exceptionEnAttenteEnBase, close: closeEnBase(MAINTENANT),
      derniereMarquee: derniereMarqueeEnBase, prise: priseEnBase, reponseDepuis: reponseDepuisEnBase, envoiIncertain: envoiIncertainEnBase,
      repondueDansGmail: repondueDansGmailEnBase, reponsePrevueEnAttente: reponsePrevueEnAttenteEnBase,
      ombreTraite: ombreTraiteEnBase, serviceEnvoiDepuis: serviceEnvoiDepuisEnBase, ticketService: ticketServiceEnBase, derniereAttente: derniereDecisionAttenteEnBase,
      futurlogDepuis: futurlogDepuisEnBase, futurlogARepondu, attendFuturlog: attendFuturlogEnBase,
      apresCloture: suiteApresClotureEnBase, gesteEnAttente: gesteEnAttenteEnBase, repondueAvantLecture: repondueAvantLectureEnBase, merciEnDernier: merciEnDernierEnBase, serviceARepondu,
    }).from(s.dossiers).where(sql`"dossiers"."id" <> ${ids.spam!}`);
    const attendu: Record<string, string> = {
      deuxExceptions: 'aVous', produitDefectueux: 'aVous', exception: 'aVous', prise: 'aVous', priseRepondue: 'attente', reglee: 'reglees', service: 'autre', envoiIncertain: 'aVous',
      reponseGmail: 'attente', reponseGmailAvant: 'attente', dernierService: 'aVous', incertainPuisGmail: 'aVous', priseGmail: 'attente',
      autreFilClienteApres: 'aVous', autreFilClienteAvant: 'attente', autreFilServiceApres: 'attente', reponseAutreFil: 'attente', reponseAutreFilAvant: 'aVous', reponseAutreFilAttente: 'aVous', repriseDejaRepondue: 'attente', repriseNouveauMessage: 'aVous',
      auteurPerime: 'aVous', lectureImpossible: 'aVous', messageFil: 'aVous', autreFilInconnu: 'aVous',
      r1Brow: 'aVous', r1Flux: 'aVous', r1Planifie: 'traitees', r1Annule: 'aVous', r1Echec: 'aVous', r1Vieux: 'aVous', r1Manuelle: 'attente', r1Gmail: 'attente',
      r1Close: 'reglees', r1Redecide: 'autre', autreCourt: 'aVous', autreDemarchage: 'aVous',
      ombreModele: 'attente', ombreLaisse: 'attente', ombreRecrit: 'attente', ombreSansReponse: 'aVous', serviceEnvoye: 'traitees', ticketService: 'futurlog' /* réunion du 21/12 : la réclamation attend Futurlog */, serviceAnnule: 'attente', notification: 'autre',
      dateGmail: 'autre', datePerimee: 'autre', dateEquipe: 'attente', ombreAncienne: 'attente', deuxFils: 'autre',
      humainCliente: 'aVous', humainClienteReglee: 'reglees', humainEquipe: 'attente', lecturePanne: 'aVous', lecturePanneSeule: 'aVous', lectureDivergente: 'aVous',
    };
    assert.equal(lignes.length, Object.keys(attendu).length);
    for (const l of lignes) {
      const nom = Object.entries(ids).find(([, v]) => v === l.id)![0];
      assert.equal(l.groupe, attendu[nom], `SQL : ${nom}`);
      assert.equal(groupeDemande({ ...l, close: Boolean(l.close), envoiIncertain: Boolean(l.envoiIncertain), repondueDansGmail: Boolean(l.repondueDansGmail), reponsePrevueEnAttente: Boolean(l.reponsePrevueEnAttente), ombreTraite: Boolean(l.ombreTraite), serviceEnvoiDepuis: Boolean(l.serviceEnvoiDepuis), ticketService: Boolean(l.ticketService), derniereAttente: Boolean(l.derniereAttente), futurlogDepuis: Boolean(l.futurlogDepuis), futurlogARepondu: Boolean(l.futurlogARepondu), attendFuturlog: Boolean(l.attendFuturlog) }), l.groupe, `fonction : ${nom}`);
    }
    // Les faits de la page : la date de la réponse Gmail, seulement quand elle compte.
    assert.equal((await faitsDeLaDemande(base.db, ids.reponseGmail!, MAINTENANT))?.reponseGmailLe?.toISOString(), h(2).toISOString());
    assert.equal((await faitsDeLaDemande(base.db, ids.reponseGmailAvant!, MAINTENANT))?.reponseGmailLe?.toISOString(), h(4).toISOString());
    assert.equal((await faitsDeLaDemande(base.db, ids.autreFilClienteApres!, MAINTENANT))?.reponseGmailLe, null);
    assert.equal((await faitsDeLaDemande(base.db, ids.dernierService!, MAINTENANT))?.reponseGmailLe, null);
    const { lignes: aVous } = await lireDemandes(base.db, 'aVous', null, MAINTENANT, 1);
    assert.equal(await compterAVousDeRepondre(base.db, MAINTENANT), aVous.length);
    assert.equal(aVous.length, 27); // dont les deux demandes « Autre » du détail de sous-catégorie et « ombreSansReponse » (l'ombre ne change pas la référence)
    assert.ok(aVous.some((l) => l.id === ids.envoiIncertain), 'un envoi incertain reste « À vous de répondre » : la page dit « vérifiez dans Gmail »');
    // Accueil (contre-revue E1) : même ensemble et même compte que la liste, les plus anciennes d'abord ; une demande prise ou d'envoi incertain
    // y est, sans exception à régler d'ici ; une demande répondue dans Gmail n'y est plus.
    const accueil = await requeteAVousAccueil(base.db, MAINTENANT, 501);
    assert.equal(accueil.length, await compterAVousDeRepondre(base.db, MAINTENANT));
    assert.deepEqual(accueil.map((l) => l.dossier).sort((x, y) => x - y), aVous.map((l) => l.id).sort((x, y) => x - y));
    for (const nom of ['envoiIncertain', 'prise', 'exception', 'deuxExceptions']) assert.ok(accueil.some((l) => l.dossier === ids[nom]), `accueil : ${nom}`);
    for (const nom of ['reponseGmail', 'priseGmail', 'priseRepondue', 'ombreModele', 'ombreLaisse', 'serviceEnvoye', 'ticketService']) assert.ok(!accueil.some((l) => l.dossier === ids[nom]), `accueil sans : ${nom}`);
    // Lot R1 : une réponse prévue sans suite est listée à l'accueil, sans exception à régler (nombre 0 : « Lire et répondre ») ; planifiée, répondue ou close : absente.
    for (const nom of ['r1Brow', 'r1Flux', 'r1Annule', 'r1Echec', 'r1Vieux']) { assert.ok(accueil.some((l) => l.dossier === ids[nom]), `accueil : ${nom}`); assert.equal(accueil.find((l) => l.dossier === ids[nom])!.nombre, 0, nom); }
    for (const nom of ['r1Planifie', 'r1Manuelle', 'r1Gmail', 'r1Close', 'r1Redecide']) assert.ok(!accueil.some((l) => l.dossier === ids[nom]), `accueil sans : ${nom}`);
    assert.equal((await faitsDeLaDemande(base.db, ids.r1Brow!, MAINTENANT))?.groupe, 'aVous');
    const ligne = (nom: string) => accueil.find((l) => l.dossier === ids[nom])!;
    assert.equal(ligne('prise').nombre, 0);
    assert.equal(ligne('deuxExceptions').nombre, 2);
    assert.ok(accueil.every((l) => l.derniere !== null), 'chaque ligne a une décision à montrer');
    for (let i = 1; i < accueil.length; i += 1) assert.ok(accueil[i - 1]!.recuLe.getTime() <= accueil[i]!.recuLe.getTime(), 'les plus anciennes d\'abord, sur la date affichée');
  });

  it('dates : la date Gmail du dernier message de la cliente quand l\'auteur relevé est frais, sinon l\'heure de lecture, dite telle ; le tri suit la date affichée', async () => {
    const f = async (nom: string) => (await faitsDeLaDemande(base.db, ids[nom]!, MAINTENANT))!;
    const dg = await f('dateGmail');
    assert.equal(dg.recuSource, 'gmail');
    assert.equal(dg.recuLe.toISOString(), h(10).toISOString(), 'la date du message chez Gmail, pas l\'heure de lecture (h(3))');
    const dp = await f('datePerimee');
    assert.equal(dp.recuSource, 'lecture', 'auteur relevé avant la dernière décision : la cliente a pu réécrire, la date Gmail est périmée');
    assert.equal(dp.recuLe.toISOString(), h(3).toISOString());
    const de = await f('dateEquipe');
    assert.equal(de.recuSource, 'lecture', 'dernier message de l\'équipe : jamais présenté comme celui de la cliente');
    assert.equal(de.recuLe.toISOString(), h(3).toISOString());
    // La liste dit la même chose que la page, et trie dessus.
    const { lignes } = await lireDemandes(base.db, 'autre', null, MAINTENANT, 1, 'attente');
    const l = (nom: string) => lignes.find((x) => x.id === ids[nom])!;
    assert.deepEqual([l('dateGmail').recuSource, l('dateGmail').recuLe.toISOString()], ['gmail', h(10).toISOString()]);
    assert.deepEqual([l('datePerimee').recuSource, l('datePerimee').recuLe.toISOString()], ['lecture', h(3).toISOString()]);
    for (let i = 1; i < lignes.length; i += 1) assert.ok(lignes[i - 1]!.recuLe.getTime() <= lignes[i]!.recuLe.getTime(), 'tri « en attente » : la date affichée, la plus ancienne d\'abord');
    assert.ok(lignes.findIndex((x) => x.id === ids.dateGmail) < lignes.findIndex((x) => x.id === ids.datePerimee), 'le message de h(10) passe avant la lecture de h(3)');
  });

  it('dates : sur une demande à deux conversations, la date Gmail est celle de la conversation de la dernière lecture, sinon « lu »', async () => {
    const f = (await faitsDeLaDemande(base.db, ids.deuxFils!, MAINTENANT))!;
    assert.equal(f.recuSource, 'lecture', 'la conversation lue en dernier n\'a pas de date Gmail : la date d\'une conversation plus ancienne ne passe pas pour la sienne');
    assert.equal(f.recuLe.toISOString(), h(2).toISOString());
    const { lignes } = await lireDemandes(base.db, 'autre', null, MAINTENANT, 1);
    assert.deepEqual([lignes.find((l) => l.id === ids.deuxFils)!.recuSource, lignes.find((l) => l.id === ids.deuxFils)!.recuLe.toISOString()], ['lecture', h(2).toISOString()]);
  });

  it('ombre : seule la ligne de la dernière décision du routeur compte, jamais celle d\'un message plus ancien (SQL et lecture)', async () => {
    assert.equal((await faitsDeLaDemande(base.db, ids.ombreAncienne!, MAINTENANT))?.groupe, 'attente', 'pas « Traitées par le service » sur l\'ombre du premier message');
    const t = await traitementsDesDemandes(base.db, [ids.ombreAncienne!, ids.ombreModele!]);
    assert.equal(t.get(ids.ombreAncienne!)!.ombre, null, 'la lecture et le SQL retiennent la même ligne : aucune');
    assert.equal(t.get(ids.ombreModele!)!.ombre?.codeMessage, 'T3');
  });

  it('ce que le service a fait ou aurait fait : ombre, envoi, réclamation, réponse de l\'équipe', async () => {
    const t = await traitementsDesDemandes(base.db, [ids.ombreModele!, ids.ombreLaisse!, ids.ombreRecrit!, ids.serviceEnvoye!, ids.ticketService!, ids.r1Manuelle!, ids.reponseGmail!]);
    assert.equal(t.get(ids.ombreModele!)!.ombre?.codeMessage, 'T3');
    assert.equal(t.get(ids.ombreModele!)!.reponseEquipe?.source, 'gmail');
    assert.equal(t.get(ids.ombreLaisse!)!.ombre?.routeAujourdhui, 'exception');
    assert.equal(t.get(ids.serviceEnvoye!)!.envoi?.statut, 'envoye');
    assert.equal(t.get(ids.ticketService!)!.ticket?.codeAction, 'F1');
    assert.equal(t.get(ids.r1Manuelle!)!.reponseEquipe?.source, 'application');
    assert.equal(t.get(ids.reponseGmail!)!.ombre, null);
  });

  it('« C\'est réglé » groupé : tout ou rien dans une transaction ; une décision qui n\'est plus une exception est passée, pas un refus global', async () => {
    const marques = async () => Number((await base.sql`select count(*)::int as n from exceptions_traitees where decision_id in (${dec.exA!}, ${dec.exB!})`)[0]!.n);
    // Une erreur au second geste : le premier est annulé avec elle.
    let n = 0;
    const casse = async (db: Parameters<typeof marquerTraitee>[0], d: { auteur: string; decisionId: number }) => {
      n += 1;
      if (n === 2) throw new Error('coupure');
      return marquerTraitee(db, d);
    };
    await assert.rejects(gesteGroupe(base.db, casse, 'equipe@example.test', [dec.exA!, dec.exB!]), /coupure/);
    assert.equal(await marques(), 0, 'rien d\'écrit');
    const r = await gesteGroupe(base.db, marquerTraitee, 'equipe@example.test', [dec.exA!, dec.pasException!, dec.exB!]);
    assert.deepEqual(r, { changees: 2, refus: ['pas_une_exception'] });
    assert.equal(await marques(), 2);
    const [g] = await base.db.select({ g: groupeEnBase(MAINTENANT) }).from(s.dossiers).where(sql`"dossiers"."id" = ${ids.deuxExceptions!}`);
    assert.equal(g!.g, 'reglees');
  });

  // Lot 5 (2026-11-16) : réponse d'attente (T15) partie, exception `reponse_attente_suite_equipe` écrite avec l'envoi (même heure, même transaction) :
  // la demande est « À vous de répondre » (notre envoi, auteur `service`, n'est pas une réponse tapée dans Gmail) ; l'accueil montre cette exception ;
  // la réponse de l'équipe ensuite (envoi manuel parti) solde l'exception. Dossier créé ici, après les comptes des tests précédents.
  // A-CONFIRMER-1225, REPONDUE-AVANT-LECTURE-1225 : un merci seul, et une réponse de l'équipe partie de l'application avant que le passage lise le message (861).
  it('un merci, ou une réponse partie avant la lecture du message : plus « À vous de répondre »', async () => {
    const db = base.db;
    const [p] = await db.insert(s.passages).values({ statut: 'reussi', mode: 'envoi', debut: h(4), fin: h(4), comptes: {} }).returning();
    const poser = async (nom: string, motif: string, auteur: 'cliente' | 'service', messageLe: Date) => {
      await db.insert(s.fils).values({ id: `fil-${nom}`, etat: 'HUMAIN', dernierAuteur: auteur, dernierMessageLe: messageLe, dernierAuteurReleveLe: MAINTENANT });
      const [d] = await db.insert(s.dossiers).values({ etat: 'HUMAIN', ouvertLe: h(6), majLe: h(3) }).returning();
      await db.insert(s.dossiersFils).values({ dossierId: d!.id, filId: `fil-${nom}` });
      await db.insert(s.decisions).values({
        passageId: p!.id, filId: `fil-${nom}`, messageGmail: `m-${nom}`, versionRouteur: 'v-test', route: 'exception', routeAujourdhui: 'exception', codeMessage: null,
        actions: [], motif, regle: '§test', urgente: false, dossierId: d!.id, decideLe: h(3),
      });
      return d!.id;
    };
    const lire = async (id: number) => (await db.select({ g: groupeEnBase(MAINTENANT) }).from(s.dossiers).where(sql`"dossiers"."id" = ${id}`))[0]!.g;
    assert.equal(await lire(await poser('merci', 'remerciement_apres_reponse', 'cliente', h(3.5))), 'attente');
    // Une question laissée à l'équipe, puis un merci : soldée dans la même conversation (merci après notre réponse), toujours due si le merci est dans une autre.
    const [p2] = await db.insert(s.passages).values({ statut: 'reussi', mode: 'envoi', debut: h(2), fin: h(2), comptes: {} }).returning();
    const merciSur = (dossierId: number, filId: string) => db.insert(s.decisions).values({
      passageId: p2!.id, filId, messageGmail: `mm-${filId}`, versionRouteur: 'v-test', route: 'exception', routeAujourdhui: 'exception', codeMessage: null,
      actions: [], motif: 'remerciement_apres_reponse', regle: '§test', urgente: false, dossierId, decideLe: h(2),
    });
    const meme = await poser('meme', 'intention_autre_sav', 'cliente', h(3.5));
    assert.equal(await lire(meme), 'aVous');
    await merciSur(meme, 'fil-meme');
    assert.equal(await lire(meme), 'attente', 'le merci solde la question de sa conversation');
    const autre = await poser('autre-fil', 'intention_autre_sav', 'cliente', h(3.5));
    await db.insert(s.fils).values({ id: 'fil-autre-merci', etat: 'HUMAIN', dernierAuteur: 'cliente', dernierMessageLe: h(2.5), dernierAuteurReleveLe: MAINTENANT });
    await db.insert(s.dossiersFils).values({ dossierId: autre, filId: 'fil-autre-merci' });
    await merciSur(autre, 'fil-autre-merci');
    assert.equal(await lire(autre), 'aVous', 'un merci ailleurs ne cache pas une question sans réponse');
    const avant = await poser('avant', 'fil_humain', 'service', h(5));
    assert.equal(await lire(avant), 'aVous', 'témoin : le dernier message n\'est pas une réponse connue de l\'équipe');
    await db.insert(s.envoisManuels).values({
      filId: 'fil-avant', dossierId: avant, auteur: 'equipe@example.test', messageGmail: 'm-avant', demandeurHache: 'h', empreinte: 'e', messageId: '<avant@example.test>', statut: 'envoye', creeLe: h(5.1), envoyeLe: h(5),
    });
    assert.equal(await lire(avant), 'attente', 'répondue depuis l\'application avant la lecture');
    await base.sql`update fils set dernier_auteur = 'cliente', dernier_message_le = ${h(4).toISOString()} where id = 'fil-avant'`;
    assert.equal(await lire(avant), 'aVous', 'la cliente a récrit après cette réponse');
  });

  it('réponse d\'attente : « À confirmer » (la cliente a sa réponse, il reste un geste), qui en sort après la réponse de l\'équipe', async () => {
    const db = base.db;
    const [p] = await db.insert(s.passages).values({ statut: 'reussi', mode: 'envoi', debut: h(4), fin: h(4), comptes: {} }).returning();
    await db.insert(s.fils).values({ id: 'fil-attente', etat: 'AUTO', dernierAuteur: 'service', dernierMessageLe: h(2.5), dernierAuteurReleveLe: MAINTENANT });
    const [d] = await db.insert(s.dossiers).values({ etat: 'AUTO', flux: 'question_produit', ouvertLe: h(3), majLe: h(2.5) }).returning();
    await db.insert(s.dossiersFils).values({ dossierId: d!.id, filId: 'fil-attente' });
    const [t15] = await db.insert(s.decisions).values({
      passageId: p!.id, filId: 'fil-attente', messageGmail: 'm-attente', versionRouteur: 'v-test', route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', codeMessage: 'T15' as never,
      actions: [], motif: 'question_produit_attente', regle: '§test', urgente: false, intentionA: 'autre_sav', intentionB: 'autre_sav', categorieFormulaire: 'Question sur un produit', dossierId: d!.id, decideLe: h(3),
    }).returning();
    await db.insert(s.envois).values({
      passageId: p!.id, decisionId: t15!.id, filId: 'fil-attente', messageGmail: 'm-attente', codeMessage: 'T15' as never, modele: 'client-question-produit', messageId: '<attente@example.test>',
      statut: 'envoye', demandeurHache: 'h', dossierId: d!.id, creeLe: h(2.9), envoyeLe: h(2.5),
    });
    await db.insert(s.decisions).values({
      passageId: p!.id, filId: 'fil-attente', messageGmail: 'attente:<attente@example.test>', versionRouteur: 'v-test', route: 'exception', routeAujourdhui: 'exception', codeMessage: null,
      actions: [], motif: 'reponse_attente_suite_equipe', regle: '§3.1 réponse d\'attente', urgente: false, dossierId: d!.id, decideLe: h(2.5),
    }).returning();
    const groupe = async () => (await db.select({ g: groupeEnBase(MAINTENANT) }).from(s.dossiers).where(sql`"dossiers"."id" = ${d!.id}`))[0]!.g;
    assert.equal(await groupe(), 'aConfirmer');
    assert.equal((await faitsDeLaDemande(db, d!.id, MAINTENANT))?.groupe, 'aConfirmer');
    assert.ok(!(await requeteAVousAccueil(db, MAINTENANT, 501)).some((l) => l.dossier === d!.id), 'la cliente a sa réponse : pas dans « À vous de répondre »');
    // A-CONFIRMER-1225 : la carte de « À confirmer », son compte, et la réponse déjà partie.
    assert.equal(await nombreDemandesAConfirmer(db, MAINTENANT), 1);
    const [carte] = await lireDemandesAConfirmer(db, MAINTENANT, 'sav@example.test');
    assert.deepEqual([carte?.id, carte?.quoi, carte?.filId, carte?.reponse?.le.toISOString()], [d!.id, 'geste', 'fil-attente', h(2.5).toISOString()]);
    // CARTE-LISIBLE-1225 : rien de plus en base : aucun fait, aucun texte, et la carte se lit quand même.
    assert.deepEqual([carte?.faits, carte?.question, carte?.futurlog, carte?.preuve, carte?.sansPiece, carte?.depuis.toISOString()], [[], null, null, null, false, h(2.5).toISOString()]);
    // Une commande, son colis, son formulaire gardé et la réponse de Futurlog : tout se lit en base ; l'en-tête du formulaire, l'e-mail et le téléphone n'y sont pas.
    await db.execute(sql`update dossiers set commande = '#15477' where id = ${d!.id}`);
    await db.insert(s.observationsColis).values({ commande: '#15477', etat: 90, colise: true, premiereVue: h(200), derniereVue: h(1), etatDepuis: h(48), livreeVueLe: h(48) });
    await db.insert(s.ticketsPortail).values({ ticketFuturlog: '482977', statut: 'attente_nous', statutBrut: 'pending', commande: '#15477', creeLe: h(40), majLe: h(2), messages: 1, dernierMessageLe: h(2), dernierAuteur: 'futurlog', dernierMessageEmpreinte: 'b'.repeat(64), releveLe: h(1), dossierId: d!.id });
    await db.execute(sql`insert into messages_portail (ticket_futurlog, message_id, le, auteur, texte) values ('482977', '1', ${h(2).toISOString()}::timestamptz, 'futurlog', ${'Bonjour,\n\n**Erreur de notre part.** Avez-vous une photo du colis ?\n\nCordialement,\nEquipe Supply Chain'})`);
    const corps = 'Vous avez reçu un nouveau message du formulaire.\n\nNom:\nCliente Exemple\n\nE-mail:\ncliente@exemple.test\n\nTelephone:\n06 00 00 00 11\n\nMessage:\nBonjour, il me manque un flacon.';
    await garderFils(db, [{ id: 'fil-attente', messages: [{ id: 'm-attente', labelIds: ['INBOX'], date: h(3).getTime(), entetes: {}, de: { nom: 'Boutique', adresse: 'mailer@shopify.com' }, repondreA: { nom: 'Cliente', adresse: 'cliente@exemple.test' }, a: [], objet: 'Nouveau message de client', texte: corps, piecesJointes: false }] }], h(1));
    await garderLecture(db, `shopify:client:${d!.id}`, { fiches: [{ numero: '#15477', duClient: true, tags: [], commande: { numero: '#15477', creeeLe: '2026-11-01T10:00:00Z', lignesSku: [{ titre: 'Teinture brun', sku: 'T', quantite: 2 }] } }, { numero: '#15478', duClient: false, tags: [], commande: null }], client: null, historique: null }, h(1));
    const [pleine] = await lireDemandesAConfirmer(db, MAINTENANT, 'sav@example.test');
    assert.deepEqual([pleine?.question, pleine?.ticket, pleine?.futurlog?.texte, pleine?.preuve, pleine?.sansPiece, pleine?.depuis.toISOString(), pleine?.vu],
      ['Il me manque un flacon.', '482977', 'Erreur de notre part. Avez-vous une photo du colis ?', 'photos', true, h(2).toISOString(), h(3).getTime()]);
    assert.deepEqual(pleine?.faits.map((f) => f.texte), ['Commande du 1er novembre', '2\u00a0× Teinture brun', 'Colis livré selon Futurlog, vu le 11 novembre', 'Réclamation ouverte le 11 novembre']);
    // AVIS-PIECES-1225 : ses pièces avec l'avis gardé, la plus récente d'abord ; une vidéo dit pourquoi elle n'est pas lue, une photo pas encore lue ne dit rien, les nôtres n'y sont pas.
    const piece = (cle: string, type: string) => ({ cle, nom: 'IMG.jpg', type, taille: 90_000, attachmentId: `a-${cle}`, enLigne: false, emailJoint: false });
    const ecrit = (id: string, n: number, adresse: string, labelIds: string[], pieces: ReturnType<typeof piece>[]) => ({ id, labelIds, date: h(n).getTime(), entetes: {}, de: { nom: 'X', adresse }, repondreA: null, a: [], objet: 'Colis', texte: 'Voici.', piecesJointes: true, pieces });
    await garderFils(db, [{ id: 'fil-attente', messages: [ecrit('m-attente', 3, 'cliente@exemple.test', ['INBOX'], [piece('1', 'image/jpeg'), piece('2', 'video/mp4'), piece('3', 'image/jpeg')]), ecrit('m-nous', 2.5, 'sav@example.test', ['SENT'], [piece('1', 'video/mp4')])] }], h(0.5));
    await garderAvis(db, { messageId: 'm-attente', cle: '1' }, { codes: { type_piece: 'photo_produit', produit_visible: true, instruction_detectee: false, defaut_visible: 'oui', etiquette_lisible: 'sans_objet', code_barres_concorde: 'sans_objet',
      attestation_formulaire: 'sans_objet', attestation_remplie: 'sans_objet', attestation_signee: 'sans_objet', nom_concordant: 'sans_objet' } }, h(1));
    const [avecPieces] = await lireDemandesAConfirmer(db, MAINTENANT, 'sav@example.test');
    assert.deepEqual(avecPieces?.pieces.map((p) => [p.texte.split(/[,:]/)[0]!.trim(), p.ton]), [['Vidéo', 'attention'], ['Photo du produit', 'neutre']]);
    assert.equal(avecPieces?.sansPiece, false);
    assert.deepEqual((await lireDemandesAConfirmer(db, MAINTENANT, null))[0]?.pieces, [], 'adresse du SAV inconnue : aucune pièce attribuée à la cliente');
    await db.execute(sql`delete from lectures_gardees where cle like 'pieces:avis:%'`);
    // E-mail de Futurlog à lire : le portail n'attend rien de nous ; son dernier message y est quand même cité.
    await db.execute(sql`update tickets_portail set statut = 'attente_futurlog' where ticket_futurlog = '482977'`);
    await db.execute(sql`update decisions set motif = 'mail_futurlog_a_lire' where dossier_id = ${d!.id} and motif = 'reponse_attente_suite_equipe'`);
    const [parMail] = await lireDemandesAConfirmer(db, MAINTENANT, 'sav@example.test');
    assert.deepEqual([parMail?.quoi, parMail?.mailFuturlog, parMail?.preuve, parMail?.futurlog?.texte, parMail?.depuisQuoi], ['geste', true, null, 'Erreur de notre part. Avez-vous une photo du colis ?', 'futurlog']);
    await db.execute(sql`update decisions set motif = 'reponse_attente_suite_equipe' where dossier_id = ${d!.id} and motif = 'mail_futurlog_a_lire'`);
    for (const q of [`delete from tickets_portail where ticket_futurlog = '482977'`, `delete from messages_portail where ticket_futurlog = '482977'`, `delete from observations_colis where commande = '#15477'`,
      `delete from fils_gardes where fil_id = 'fil-attente'`, `delete from lectures_gardees where cle = 'shopify:client:${d!.id}'`]) await db.execute(sql.raw(q));
    await db.execute(sql`update dossiers set commande = null where id = ${d!.id}`);
    // REMBOURSER-ET-PREVENIR-1225 : fiche en cours (le service appelle Shopify, ou issue inconnue) : la fiche porte le geste, pas de carte en double. Remboursement fait depuis son
    // message : la carte revient sans jamais reproposer « Rembourser », pour le lui dire. Un remboursement d'avant son message ne compte pas.
    await db.execute(sql`insert into reponses_pretes (dossier_id, fil_id, empreinte, version, gestes, gabarit, passage_id) values (${d!.id}, 'fil-attente', ${'a'.repeat(64)}, 'v', array['remboursement','renvoi']::text[], 'Bonjour', ${p!.id})`);
    assert.deepEqual((await lireDemandesAConfirmer(db, MAINTENANT, 'sav@example.test')).map((x) => x.gestes), [['remboursement', 'renvoi']], 'avant : proposé');
    const fiche = async (etat: string, faiteLe: Date | null) => {
      await db.execute(sql`delete from fiches_remboursement`);
      await db.execute(sql`insert into fiches_remboursement (dossier_id, commande, regle, simulee, etat, montant_propose_centimes, deja_rembourse_centimes, difference_relue_centimes, demandee_par, motif_demande, validee_par, validee_le, faite_par, faite_le, faite_par_service, cle_idempotence, rembourse_le)
        values (${d!.id}, '#15432', 'demande_equipe', false, ${etat}, 1250, 0, ${faiteLe === null ? null : 1250}, 'equipe@example.test', 'Produit cassé', 'equipe@example.test', now(), null, ${faiteLe === null ? null : faiteLe.toISOString()}::timestamptz, true, gen_random_uuid(), now())`);
      return (await lireDemandesAConfirmer(db, MAINTENANT, 'sav@example.test')).map((x) => [x.id, x.rembourse?.centimes ?? null, x.gestes.includes('remboursement')]);
    };
    for (const etat of ['rembourse_en_cours', 'ambigu']) assert.deepEqual(await fiche(etat, null), [], etat);
    assert.deepEqual(await fiche('faite', h(2)), [[d!.id, 1250, false]]);
    assert.deepEqual((await fiche('faite', h(90))).map((x) => [x[0], x[1]]), [[d!.id, null]]);
    await db.execute(sql`delete from fiches_remboursement`);
    assert.deepEqual(await gestesAnciens(db, MAINTENANT, h(1)).then((g) => g?.n), 1);
    assert.equal(await gestesAnciens(db, MAINTENANT, h(48)), null, 'trop récente pour un rappel');
    await db.insert(s.envoisManuels).values({
      filId: 'fil-attente', dossierId: d!.id, auteur: 'equipe@example.test', messageGmail: 'm-attente', demandeurHache: 'h', empreinte: 'e', messageId: '<attente-eq@example.test>', statut: 'envoye', creeLe: h(1), envoyeLe: h(1),
    });
    // Revue du lot 5 : une réponse d'attente n'est pas une réponse du service. Après la réponse de l'équipe, la demande est « En attente de la
    // cliente », jamais « Traitées par le service » (mutant : MESSAGES_ATTENTE retiré de serviceEnvoiDepuisEnBase ou de la ligne « traitees »).
    assert.equal(await groupe(), 'attente');
    const faits = async (id: number) => (await db.select({
      ombre: ombreTraiteEnBase, envoi: serviceEnvoiDepuisEnBase, prevue: reponsePrevueEnAttenteEnBase, attente: derniereDecisionAttenteEnBase,
    }).from(s.dossiers).where(sql`"dossiers"."id" = ${id}`))[0]!;
    assert.deepEqual(await faits(d!.id), { ombre: false, envoi: false, prevue: true, attente: true });
    // Témoin : T15 décidée en ombre (rien de parti, aucune exception) : la ligne d'ombre ne dit pas « aurait traité seul », la demande reste
    // « À vous de répondre » (mutant : T15 exclue de reponsePrevueEnAttenteEnBase partout, la demande tomberait en « autre »).
    await db.insert(s.fils).values({ id: 'fil-attente-ombre', etat: 'AUTO', dernierAuteur: 'cliente', dernierMessageLe: h(3), dernierAuteurReleveLe: MAINTENANT });
    const [o] = await db.insert(s.dossiers).values({ etat: 'AUTO', flux: 'question_produit', ouvertLe: h(3), majLe: h(3) }).returning();
    await db.insert(s.dossiersFils).values({ dossierId: o!.id, filId: 'fil-attente-ombre' });
    const [t15o] = await db.insert(s.decisions).values({
      passageId: p!.id, filId: 'fil-attente-ombre', messageGmail: 'm-attente-ombre', versionRouteur: 'v-test', route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', codeMessage: 'T15' as never,
      actions: [], motif: 'question_produit_attente', regle: '§test', urgente: false, intentionA: 'autre_sav', intentionB: 'autre_sav', categorieFormulaire: 'Question sur un produit', dossierId: o!.id, decideLe: h(3),
    }).returning();
    await db.insert(routesOmbre).values({
      decisionId: t15o!.id, filId: 'fil-attente-ombre', messageGmail: 'm-attente-ombre', memeMessage: true, versionDecision: 'v-test', versionOmbre: 'v-ombre', passageId: p!.id,
      route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', codeMessage: 'T15', motif: 'question_produit_attente', regle: '§test', sansClassifieur: false, source: 'chaine',
    });
    assert.equal((await db.select({ g: groupeEnBase(MAINTENANT) }).from(s.dossiers).where(sql`"dossiers"."id" = ${o!.id}`))[0]!.g, 'aVous');
    assert.deepEqual(await faits(o!.id), { ombre: false, envoi: false, prevue: true, attente: true });
    // T15 planifiée, pas encore partie (décision du vendredi soir, ou envoi_actif coupé) : rien n'est parti, personne n'a répondu : « À vous de répondre »,
    // jamais « En attente de la cliente » (mutant : MESSAGES_ATTENTE retiré de reponseDepuisEnBase).
    await db.insert(s.envois).values({
      passageId: p!.id, decisionId: t15o!.id, filId: 'fil-attente-ombre', messageGmail: 'm-attente-ombre', codeMessage: 'T15' as never, modele: 'client-question-produit',
      messageId: '<attente-planifiee@example.test>', statut: 'planifie', demandeurHache: 'h', dossierId: o!.id, creeLe: h(2.9),
    });
    assert.equal((await db.select({ g: groupeEnBase(MAINTENANT) }).from(s.dossiers).where(sql`"dossiers"."id" = ${o!.id}`))[0]!.g, 'aVous');
  });
  it('ATTENTE-IA-1222 : réponse de l\'IA qui fait attendre (exception `attente:` écrite avec elle) : « À confirmer », puis « En attente » après la réponse de l\'équipe ; sans cette marque : « Traitée »', async () => {
    const db = base.db;
    const [p] = await db.insert(s.passages).values({ statut: 'reussi', mode: 'envoi', debut: h(4), fin: h(4), comptes: {} }).returning();
    const demande = async (cle: string, attente: boolean) => {
      await db.insert(s.fils).values({ id: `fil-${cle}`, etat: 'AUTO', dernierAuteur: 'service', dernierMessageLe: h(2.5), dernierAuteurReleveLe: MAINTENANT });
      const [d] = await db.insert(s.dossiers).values({ etat: 'AUTO', flux: null, ouvertLe: h(3), majLe: h(2.5) }).returning();
      await db.insert(s.dossiersFils).values({ dossierId: d!.id, filId: `fil-${cle}` });
      const exception = { passageId: p!.id, filId: `fil-${cle}`, versionRouteur: 'v-test', route: 'exception' as const, routeAujourdhui: 'exception' as const, codeMessage: null, actions: [], regle: '§test', urgente: false, dossierId: d!.id };
      const [x] = await db.insert(s.decisions).values({ ...exception, messageGmail: `m-${cle}`, motif: 'mixed', decideLe: h(3) }).returning();
      await db.insert(s.envois).values({
        passageId: p!.id, decisionId: x!.id, filId: `fil-${cle}`, messageGmail: `m-${cle}`, codeMessage: 'REDACTION' as never, modele: 'redaction', messageId: `<${cle}@example.test>`,
        statut: 'envoye', demandeurHache: 'h', dossierId: d!.id, redactionId: 990_000 + d!.id, creeLe: h(2.9), envoyeLe: h(2.5),
      });
      if (attente) await db.insert(s.decisions).values({ ...exception, messageGmail: `attente:<${cle}@example.test>`, motif: 'reponse_attente_suite_equipe', decideLe: h(2.5) });
      return d!.id;
    };
    const groupe = async (id: number) => (await db.select({ g: groupeEnBase(MAINTENANT) }).from(s.dossiers).where(sql`"dossiers"."id" = ${id}`))[0]!.g;
    const avec = await demande('ia-attente', true);
    assert.equal(await groupe(await demande('ia-reponse', false)), 'traitees', 'témoin : une vraie réponse sort de la liste');
    assert.equal(await groupe(avec), 'aConfirmer');
    // SERVICE-A-REPONDU-1225 : il reste un geste, et le service a répondu : la demande est dans les deux onglets, avec son étiquette, à la liste comme au compte.
    for (const g of ['aConfirmer', 'traitees'] as const) assert.equal((await lireDemandes(db, g, null, MAINTENANT, 1)).lignes.find((l) => l.id === avec)?.groupe, 'aConfirmer', g);
    assert.equal((await lireDemandes(db, 'aConfirmer', null, MAINTENANT, 1)).lignes.find((l) => l.id === avec)?.serviceAEcrit, true);
    for (const filtres of [{}, { nonReglees: 2 as const }]) {
      assert.equal((await compterDemandes(db, null, MAINTENANT, filtres)).traitees, (await lireDemandes(db, 'traitees', null, MAINTENANT, 1, 'recentes', filtres)).lignes.length);
    }
    await db.insert(s.envoisManuels).values({
      filId: 'fil-ia-attente', dossierId: avec, auteur: 'equipe@example.test', messageGmail: 'm-ia-attente', demandeurHache: 'h', empreinte: 'e', messageId: '<ia-attente-eq@example.test>', statut: 'envoye', creeLe: h(1), envoyeLe: h(1),
    });
    assert.equal(await groupe(avec), 'attente');
  });
  it('revue adverse du lot 3 : une demande sans activité depuis 45 jours dont la réclamation Futurlog attend encore sa réponse n\'est jamais « Réglée » (G13 dans la liste) ; sans ticket : réglée', async () => {
    const db = base.db;
    const [p] = await db.insert(s.passages).values({ statut: 'reussi', mode: 'envoi', debut: h(1200), fin: h(1200), comptes: {} }).returning();
    const lire = async (id: number) => (await db.select({ close: closeEnBase(MAINTENANT), g: groupeEnBase(MAINTENANT) }).from(s.dossiers).where(sql`"dossiers"."id" = ${id}`))[0]!;
    const demande = async (fil: string, ticket: boolean) => {
      await db.insert(s.fils).values({ id: fil, etat: 'AUTO' });
      const [d] = await db.insert(s.dossiers).values({ etat: 'AUTO', flux: 'flux_1', ouvertLe: h(1100), majLe: h(45 * 24) }).returning();
      await db.insert(s.dossiersFils).values({ dossierId: d!.id, filId: fil });
      const [x] = await db.insert(s.decisions).values({
        passageId: p!.id, filId: fil, messageGmail: `m-${fil}`, versionRouteur: 'v-test', route: 'aucune_action', routeAujourdhui: 'aucune_action',
        codeMessage: null, actions: [], motif: 'x', regle: '§test', urgente: false, dossierId: d!.id, decideLe: h(45 * 24),
      }).returning();
      if (ticket) await db.insert(s.tickets).values({ passageId: p!.id, decisionId: x!.id, commande: `#${fil}`, codeAction: 'F1', statut: 'cree', dossierId: d!.id, ticketFuturlog: '55555', creeLe: h(45 * 24) });
      return d!.id;
    };
    const avec = await demande('fil-g13-ticket', true);
    const sans = await demande('fil-g13-sans', false);
    assert.equal(Boolean((await lire(avec)).close), false);
    assert.equal((await lire(avec)).g, 'futurlog', 'une réclamation du service encore chez Futurlog : « À Futurlog de répondre » (réunion du 21/12), jamais réglée');
    assert.equal((await lire(sans)).g, 'reglees', 'témoin : sans réclamation, la règle des 30 jours');
    assert.ok(!(await lireDemandes(db, 'reglees', null, MAINTENANT, 1)).lignes.some((l) => l.id === avec));
  });

  it('réunion du 21/12 : un message de l\'équipe à Futurlog sort la demande de « À vous de répondre » dès le clic ; la réponse de Futurlog au portail l\'y ramène', async () => {
    const db = base.db;
    const [p] = await db.insert(s.passages).values({ statut: 'reussi', mode: 'envoi', debut: h(30), fin: h(30), comptes: {} }).returning();
    const lire = async (id: number) => (await db.select({ g: groupeEnBase(MAINTENANT) }).from(s.dossiers).where(sql`"dossiers"."id" = ${id}`))[0]!.g;
    await db.insert(s.fils).values({ id: 'fil-fl-1221', etat: 'AUTO' });
    const [d] = await db.insert(s.dossiers).values({ etat: 'AUTO', flux: 'flux_1', commande: '#19646', ouvertLe: h(20), majLe: h(20) }).returning();
    await db.insert(s.dossiersFils).values({ dossierId: d!.id, filId: 'fil-fl-1221' });
    await db.insert(s.decisions).values({
      passageId: p!.id, filId: 'fil-fl-1221', messageGmail: 'm-fl-1221', versionRouteur: 'v-test', route: 'exception', routeAujourdhui: 'exception',
      codeMessage: null, actions: [], motif: 'x', regle: '§test', urgente: false, dossierId: d!.id, decideLe: h(10),
    });
    assert.equal(await lire(d!.id), 'aVous', 'témoin : une exception sans suite');
    const [t] = await db.insert(ticketsManuels).values({ dossierId: d!.id, commande: '#19646', sujet: 'Changement de point relais', texte: 'Bonjour', auteur: 'equipe@exemple.fr', statut: 'planifie', creeLe: h(1) }).returning();
    assert.equal(await lire(d!.id), 'futurlog', 'le ticket demandé (même pas encore parti) compte comme une suite');
    await db.update(ticketsManuels).set({ statut: 'annule' }).where(sql`"id" = ${t!.id}`);
    assert.equal(await lire(d!.id), 'aVous', 'un ticket retiré avant le passage ne compte pas');
    await db.update(ticketsManuels).set({ statut: 'envoye', ticketFuturlog: '777001', envoyeLe: h(1) }).where(sql`"id" = ${t!.id}`);
    await db.insert(s.ticketsPortail).values({ ticketFuturlog: '777001', statut: 'attente_futurlog', statutBrut: 'waiting', commande: '#19646', creeLe: h(1), majLe: h(1), messages: 1,
      dernierMessageLe: h(1), dernierAuteur: 'marchand', dernierMessageEmpreinte: 'a'.repeat(64), releveLe: h(0.5), dossierId: d!.id });
    assert.equal(await lire(d!.id), 'futurlog');
    await db.update(s.ticketsPortail).set({ statut: 'attente_nous', dernierAuteur: 'futurlog', dernierMessageLe: h(0.5) }).where(sql`"ticket_futurlog" = '777001'`);
    assert.equal(await lire(d!.id), 'aConfirmer', 'Futurlog a répondu dans MyFuturLog : à confirmer');
    await db.insert(ticketsManuels).values({ dossierId: d!.id, ticketCible: '777001', texte: 'Merci', auteur: 'equipe@exemple.fr', statut: 'planifie', creeLe: h(0.2) });
    assert.equal(await lire(d!.id), 'futurlog', 'on lui a répondu : de nouveau à Futurlog');
  });

  // ATTENTE-CLIENTE-1221 : un remboursement dont la demande attend la cliente sort de « À valider » 7 jours au plus ; jamais celui que l'équipe a demandé.
  it('remboursements « En attente de la cliente » : attente de la cliente, 7 jours, règles exclues ; le compteur du menu les retire', async () => {
    const fiche = async (dossier: string, regle: string, creeLe: Date, commande: string) => (await base.sql`insert into fiches_remboursement
      (dossier_id, commande, regle, simulee, montant_propose_centimes, total_paye_centimes, deja_rembourse_centimes, demandee_par, motif_demande, cree_le)
      values (${ids[dossier]!}, ${commande}, ${regle}, false, 100, 100, 0, ${regle === 'demande_equipe' ? 'equipe@example.test' : null}, ${regle === 'demande_equipe' ? 'Motif fictif' : null}, ${creeLe.toISOString()}) returning id`)[0]!.id as number;
    const [avant, avantTout] = [await nombreAValider(base.db, attendLaCliente(MAINTENANT)), await nombreAValider(base.db)];
    const attend = await fiche('priseRepondue', 'perte_choix', h(24), '#15601');
    const vieille = await fiche('priseRepondue', 'perte_choix', h(8 * 24), '#15602');
    const equipe = await fiche('priseRepondue', 'demande_equipe', h(24), '#15603');
    const aVous = await fiche('prise', 'perte_choix', h(24), '#15604');
    assert.deepEqual([...await fichesEnAttenteDeLaCliente(base.db, [attend, vieille, equipe, aVous], MAINTENANT)], [attend]);
    assert.equal(await nombreAValider(base.db) - avantTout, 4);
    assert.equal(await nombreAValider(base.db, attendLaCliente(MAINTENANT)) - avant, 3);
  });

  it('notes internes (NOTES-EQUIPE-1221) : ajoutée, lue, retirée ; vide ou d’une autre demande : rien', async () => {
    const [a, b] = [ids.prise!, ids.exception!];
    await ajouterNote(base.db, { dossierId: a, note: '  Renvoi de la 19122  ', auteur: 'equipe@example.test' });
    await ajouterNote(base.db, { dossierId: a, note: '   ', auteur: 'equipe@example.test' });
    const [n, ...reste] = await notesDuDossier(base.db, a);
    assert.deepEqual([n!.note, n!.creePar, reste.length], ['Renvoi de la 19122', 'equipe@example.test', 0]);
    await retirerNote(base.db, { dossierId: b, id: n!.id });
    assert.equal((await notesDuDossier(base.db, a)).length, 1);
    await retirerNote(base.db, { dossierId: a, id: n!.id });
    assert.equal((await notesDuDossier(base.db, a)).length, 0);
  });
});
