// Revue de la vague 3 (V4-T66-PORTE-COUPEE) : porteT66 du vrai dépôt (jobs/actions.ts depotReel) sur base jetable locale (SAV_TEST_DATABASE_URL,
// migrations appliquées). T66 est envoyable ; à l'envoi, la ligne relit à l'appel les trois portes (réglage, réclamation ouverte sans mail de
// Futurlog, aucune autre T66 de la réclamation), jamais le seul réglage lu à la planification. Les parcours (jobs/parcours/conversation.test.ts)
// prouvent les motifs coupée et mail Futurlog par le vrai passage ; « déjà répondue » n'y est pas atteignable (le routeur refuse une seconde T66 :
// relance_apres_envoi), elle est donc prouvée ici sur le vrai dépôt. Données synthétiques.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { depotReel } from './actions.ts';
import { empreinteModele, fichierDuModele, lireMd } from '../core/modeles.ts';
import { revenirAuFichier, validerTexteEnVigueur } from '../store/modeles.ts';
import { ouvrir } from '../store/db.ts';
import type { Base } from '../store/db.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const JOUR = 86_400_000;
const T0 = new Date('2026-11-02T09:00:00Z');
const plus = (j: number): string => new Date(T0.getTime() + j * JOUR).toISOString();
const COMMANDE = '#15501';

describe('porteT66 : trois portes relues à l\'envoi, sur le vrai dépôt', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let passage = 0;
  let n = 0;
  let dossierId = 0;
  let decisionId = 0;
  before(async () => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => {
    await base.sql`truncate envois, tickets, mails_futurlog, decisions, dossiers_fils, dossiers, fils, passages, parametres, modeles_versions, journal_reglages restart identity cascade`;
    const [p] = await base.sql`insert into passages (statut, mode) values ('reussi', 'envoi') returning id`;
    passage = p!.id as number;
    const fil = (++n).toString(16).padStart(16, 'c');
    await base.sql`insert into fils (id, etat) values (${fil}, 'AUTO')`;
    const [d] = await base.sql`insert into dossiers (demandeur_hache, commande, etat, maj_le) values (null, ${COMMANDE}, 'AUTO', ${plus(0)}::timestamptz) returning id`;
    dossierId = d!.id as number;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${dossierId}, ${fil})`;
    const [x] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id)
      values (${passage}, ${fil}, 'm1', 'v', 'modele_brow_x', 'modele_brow_x', '[]'::jsonb, 'x', 'x', false, ${dossierId}) returning id`;
    decisionId = x!.id as number;
  });

  // Le texte de T66 validé par le vrai verbe de l'écran (store/modeles.ts), jamais une ligne écrite à la main ; `deValider` : retour au fichier.
  const valider = () => validerTexteEnVigueur(base.db, { auteur: 'equipe@exemple.test', code: 'T66', attendue: empreinteModele(lireMd(fichierDuModele('T66'))) });
  const deValider = () => revenirAuFichier(base.db, { auteur: 'equipe@exemple.test', code: 'T66', attendue: empreinteModele(lireMd(fichierDuModele('T66'))) });
  const regler = (valeur: string) => base.sql`insert into parametres (cle, valeur) values ('reponse_reclamation_en_cours', ${valeur}) on conflict (cle) do update set valeur = ${valeur}`;
  const ticket = (creeLe = plus(0), ticketFuturlog = '70001') => base.sql`insert into tickets (passage_id, decision_id, commande, code_action, statut, dossier_id, ticket_futurlog, cree_le)
    values (${passage}, ${decisionId}, ${COMMANDE}, 'F1', 'cree', ${dossierId}, ${ticketFuturlog}, ${creeLe}::timestamptz)`;
  const mail = (statut: string, recuLe: string, ticketFuturlog = '70001') => base.sql`insert into mails_futurlog (ticket_futurlog, message_gmail, dossier_id, statut, recu_le)
    values (${ticketFuturlog}, ${`mf${++n}`}, ${dossierId}, ${statut}, ${recuLe}::timestamptz)`;
  async function t66(statut: string, o: { fil?: string; envoyeLe?: string | null; creeLe?: string } = {}): Promise<number> {
    const fil = o.fil ?? (++n).toString(16).padStart(16, 'd');
    if (o.fil === undefined) await base.sql`insert into fils (id, etat) values (${fil}, 'AUTO')`;
    const [e] = await base.sql`insert into envois (passage_id, decision_id, fil_id, message_gmail, code_message, modele, message_id, statut, dossier_id, au_plus_tot, commande, envoye_le, cree_le)
      values (${passage}, ${decisionId}, ${fil}, ${`m${++n}`}, 'T66', 'T66', ${`<T66.${n}@exemple.test>`}, ${statut}, ${dossierId}, ${plus(1)}::timestamptz, ${COMMANDE}, ${o.envoyeLe ?? null}::timestamptz, ${o.creeLe ?? plus(1)}::timestamptz)
      returning id`;
    return e!.id as number;
  }
  const porte = (id: number, commande: string | null = COMMANDE) => depotReel(base.db, passage, 'v').porteT66!(id, commande);

  it('réglage absent ou coupé : coupée, illisible : la lecture lève ; relu à l\'appel, pas à la planification', async () => {
    await ticket();
    await valider();
    const id = await t66('planifie');
    assert.equal(await porte(id), 'reponse_reclamation_coupee', 'absent');
    await regler('coupe');
    assert.equal(await porte(id), 'reponse_reclamation_coupee', 'coupé');
    await regler('n\'importe quoi');
    await assert.rejects(porte(id), /valeur inconnue/, 'illisible : la lecture lève, jamais une position supposée ouverte');
    await regler('auto');
    assert.equal(await porte(id), null, 'automatique, réclamation ouverte, seule T66 : la porte s\'ouvre');
  });

  it('texte de T66 non validé, porte H8 exigée : reponse_reclamation_non_validee, relu à l\'appel (validé puis retiré entre la planification et l\'envoi) ; la position coupée passe avant', async () => {
    await ticket();
    const id = await t66('planifie');
    await regler('auto');
    // Depuis le 2026-11-22 (Simon), sans validation_textes_requise, le texte de templates/ vaut validé : la porte s'ouvre sans version validée.
    assert.equal(await porte(id), null, 'validation non exigée : texte de templates/ validé');
    await base.sql`insert into parametres (cle, valeur) values ('validation_textes_requise', 'oui')`;
    assert.equal(await porte(id), 'reponse_reclamation_non_validee', 'position automatique mais aucun texte validé');
    await valider();
    assert.equal(await porte(id), null, 'texte validé : la porte s\'ouvre');
    await deValider();
    assert.equal(await porte(id), 'reponse_reclamation_non_validee', 'retour au fichier entre la planification et l\'envoi');
    await regler('coupe');
    assert.equal(await porte(id), 'reponse_reclamation_coupee', 'la position se juge d\'abord');
  });

  it('commande inconnue ou aucune réclamation ouverte sur la commande : close', async () => {
    await valider();
    await regler('auto');
    const id = await t66('planifie');
    assert.equal(await porte(id, null), 'reclamation_close', 'commande inconnue');
    assert.equal(await porte(id), 'reclamation_close', 'aucun ticket');
    await ticket();
    assert.equal(await porte(id), null);
    await mail('resolue', plus(3));
    assert.equal(await porte(id), 'reclamation_close', 'résolue par Futurlog après le ticket');
  });

  it('mail de Futurlog autre que l\'accusé reçu après le ticket : reclamation_mail_futurlog_recu ; l\'accusé « recue » ou un mail plus ancien ne ferment rien', async () => {
    await valider();
    await regler('auto');
    await ticket(plus(2));
    const id = await t66('planifie', { creeLe: plus(3) });
    await mail('mise_a_jour', plus(1));
    assert.equal(await porte(id), null, 'mail antérieur au ticket');
    await mail('recue', plus(3));
    assert.equal(await porte(id), null, 'accusé de réception');
    await mail('mise_a_jour', plus(4));
    assert.equal(await porte(id), 'reclamation_mail_futurlog_recu');
  });

  it('une autre T66 de la commande planifiée, prévue, envoyée ou ambiguë depuis le ticket : reclamation_deja_repondue ; annulée, en échec, avant le ticket ou la ligne elle-même : la porte reste ouverte', async () => {
    await valider();
    await regler('auto');
    await ticket(plus(2));
    const id = await t66('planifie', { creeLe: plus(3) });
    assert.equal(await porte(id), null, 'seule T66 (la ligne ne se compte pas elle-même)');
    await t66('annule', { creeLe: plus(3) });
    await t66('echec', { creeLe: plus(3) });
    assert.equal(await porte(id), null, 'annulée ou en échec : ne compte pas');
    await t66('envoye', { envoyeLe: plus(1), creeLe: plus(1) });
    assert.equal(await porte(id), null, 'T66 envoyée avant la création du ticket (réclamation précédente)');
    for (const statut of ['planifie', 'prevu', 'envoye', 'ambigu']) {
      await base.sql`delete from envois where id <> ${id} and statut not in ('annule', 'echec') and envoye_le is distinct from ${plus(1)}::timestamptz`;
      const autre = await t66(statut, { envoyeLe: statut === 'envoye' ? plus(4) : null, creeLe: plus(4) });
      assert.equal(await porte(id), 'reclamation_deja_repondue', statut);
      assert.equal(await porte(autre), 'reclamation_deja_repondue', `${statut} : vue depuis l'autre ligne aussi (la première planifiée compte)`);
    }
  });
});
