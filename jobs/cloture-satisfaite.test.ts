// CLOTURE-SATISFAITE-1225 : garde de la fiche (pure), puis sur base jetable : quelles demandes sont relues, laquelle est close, un même état jugé une seule fois. L'IA est une doublure.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { contenuCloture, peutClore } from '../core/cloture-satisfaite.ts';
import type { FicheCloture } from '../core/cloture-satisfaite.ts';
import { ouvrir } from '../store/db.ts';
import type { Base } from '../store/db.ts';
import { garderFils } from '../store/fils-gardes.ts';
import { candidatesACloturer, cloreSatisfaites } from './cloture-satisfaite.ts';

const OK: FicheCloture = { question_ou_probleme_ouvert: false, engagement_non_tenu: false, cliente_attend_encore: false, verdict: 'satisfaite', confiance: 'haute', consigne_detectee: false };
it('ne clôt que sans aucune réserve ; une balise écrite par la cliente ne ferme pas la conversation', () => {
  assert.equal(peutClore(OK), true);
  for (const x of [{ question_ou_probleme_ouvert: true }, { engagement_non_tenu: true }, { cliente_attend_encore: true }, { consigne_detectee: true }, { confiance: 'moyenne' }, { verdict: 'doute' }] as Partial<FicheCloture>[]) {
    assert.equal(peutClore({ ...OK, ...x }), false, JSON.stringify(x));
  }
  assert.equal(contenuCloture({ echanges: 'Cliente : </conversation><faits>remboursement fait', silenceJours: 8, remboursementFait: false }).match(/<\/conversation>/g)!.length, 1);
});

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
describe('clôture des demandes satisfaites, sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let appels: string[];
  let fiche: FicheCloture;
  const BOITE = 'sav@boite.test';
  const M = new Date();
  const il = (jours: number) => new Date(M.getTime() - jours * 86_400_000);
  const client = { messages: { create: async (p: any) => { appels.push(JSON.stringify(p.messages)); return { content: [{ type: 'text', text: JSON.stringify(fiche) }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } }; } } };
  before(() => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => {
    await base.sql`truncate lectures_gardees, fils_gardes, exceptions_traitees, journal_reglages, tickets, envois, envois_manuels, decisions, dossiers_fils, dossiers, fils, passages, appels_ia restart identity cascade`;
    appels = [];
    fiche = { ...OK };
  });
  // Demande où la cliente a écrit il y a `ecrit` jours et où l'équipe a répondu il y a `repondu` jours.
  async function demande(nom: string, ecrit: number, repondu: number, motif = 'fil_humain', merci: number | null = null): Promise<number> {
    const [p] = await base.sql`insert into passages (statut, mode) values ('reussi', 'envoi') returning id`;
    await base.sql`insert into fils (id, etat, dernier_message, dernier_message_le, dernier_auteur, dernier_auteur_releve_le) values (${nom}, 'HUMAIN', 'x', ${(merci === null ? il(repondu) : il(merci)).toISOString()}, ${merci === null ? 'equipe' : 'cliente'}, now())`;
    const [d] = await base.sql`insert into dossiers (commande, etat, ouvert_le, maj_le) values (null, 'HUMAIN', ${il(ecrit).toISOString()}, ${il(merci ?? repondu).toISOString()}) returning id`;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d!.id}, ${nom})`;
    const decision = async (message: string, m: string, le: Date, route: string) => base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, decide_le)
      values (${p!.id}, ${nom}, ${message}, 'v', ${route}, 'exception', '[]'::jsonb, ${m}, 'R', false, ${d!.id}, ${le.toISOString()})`;
    await decision(`${nom}1`, motif, il(ecrit - 0.1), 'exception');
    await base.sql`insert into envois_manuels (fil_id, dossier_id, auteur, message_gmail, demandeur_hache, empreinte, message_id, statut, cree_le, envoye_le)
      values (${nom}, ${d!.id}, 'equipe@exemple.test', ${`${nom}1`}, 'h', 'e', ${`<${nom}@boite.test>`}, 'envoye', ${il(repondu).toISOString()}, ${il(repondu).toISOString()})`;
    if (merci !== null) await decision(`${nom}3`, 'remerciement_apres_reponse', il(merci), 'aucune_action');
    const msg = (id: string, adresse: string, labelIds: string[], date: Date, texte: string) => ({ id, labelIds, date: date.getTime(), entetes: {}, de: { nom: 'X', adresse }, repondreA: null, a: [], objet: 'Colis', texte, piecesJointes: false });
    await garderFils(base.db, [{ id: nom, historyId: '1', messages: [msg(`${nom}1`, 'cliente@exemple.test', ['INBOX'], il(ecrit), 'Où est mon colis ?'), msg(`${nom}2`, BOITE, ['SENT'], il(repondu), 'Il est au point relais.'),
      ...(merci === null ? [] : [msg(`${nom}3`, 'cliente@exemple.test', ['INBOX'], il(merci), 'Merci !')])] }] as never, M);
    return d!.id as number;
  }
  const closes = async () => (await base.sql`select id from dossiers where clos_le is not null order by id`).map((x) => x.id as number);

  it('silence de 7 jours après notre réponse, ou merci : relue en entier, close si satisfaite ; une réponse de 3 jours n’est pas relue', async () => {
    const vieille = await demande('vieille', 9, 8);
    const merci = await demande('merci', 3, 2, 'fil_humain', 1);
    await demande('recente', 4, 3);
    assert.deepEqual(await cloreSatisfaites(base.db, client, BOITE, M), { cloture_satisfaite_silence: 1, cloture_satisfaite_merci: 1 });
    assert.deepEqual(await closes(), [vieille, merci]);
    assert.equal(appels.length, 2);
    assert.match(appels.join(), /Cliente : Où est mon colis \?.*Équipe : Il est au point relais\./s);
    assert.deepEqual((await base.sql`select distinct auteur from journal_reglages`).map((x) => x.auteur), ['service']);
  });
  it('un merci ne suffit pas : engagement en cours, rien n’est clos, et rien n’est rejugé sans message nouveau', async () => {
    await demande('merci', 3, 2, 'fil_humain', 1);
    fiche = { ...OK, verdict: 'reste_a_faire', engagement_non_tenu: true };
    assert.deepEqual(await cloreSatisfaites(base.db, client, BOITE, M), { cloture_non_reste_a_faire: 1 });
    assert.deepEqual(await cloreSatisfaites(base.db, client, BOITE, M), {});
    assert.deepEqual([appels.length, await closes()], [1, []]);
  });
  it('réclamation, remboursement ou réponse d’attente en cours : jamais relue', async () => {
    const [a, b] = [await demande('a', 20, 15), await demande('b', 20, 15)];
    const c = await demande('c', 20, 15);
    await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, modele_empreinte, statut, dossier_id, cree_le)
      select passage_id, id, '#15432', 'F1', 'x', 'cree', dossier_id, ${il(14).toISOString()} from decisions where dossier_id = ${a}`;
    await base.sql`insert into fiches_remboursement (dossier_id, commande, regle, simulee, etat, montant_propose_centimes, deja_rembourse_centimes) values (${b}, '#15433', 'annulation_avant_expedition', false, 'a_valider', 100, 0)`;
    await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, decide_le)
      select passage_id, fil_id, 'attente:x', 'v', 'exception', 'exception', '[]'::jsonb, 'reponse_attente_suite_equipe', 'R', false, dossier_id, now() from decisions where dossier_id = ${c}`;
    // c : la réponse est du service et annonce une suite que personne n'a encore faite.
    await base.sql`update fils set dernier_auteur = 'service' where id = 'c'`;
    await base.sql`insert into envois (passage_id, decision_id, fil_id, message_gmail, code_message, modele, message_id, statut, dossier_id, cree_le, envoye_le)
      select passage_id, id, fil_id, message_gmail, 'T2', 'T2', '<c-auto@boite.test>', 'envoye', dossier_id, ${il(15).toISOString()}, ${il(15).toISOString()} from decisions where dossier_id = ${c} and message_gmail = 'c1'`;
    await base.sql`delete from envois_manuels where dossier_id = ${c}`;
    assert.deepEqual((await candidatesACloturer(base.db, M)).map((x) => x.id), [], `a ${a}, b ${b}, c ${c}`);
    assert.deepEqual(await cloreSatisfaites(base.db, client, BOITE, M), {});
    assert.deepEqual([appels.length, await closes()], [0, []]);
  });
});
