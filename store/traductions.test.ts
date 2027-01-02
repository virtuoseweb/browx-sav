// Traductions gardées (TRADUCTION-1215) et traduction à l'avance par la collecte (jobs/traduction-messages.ts) : une fois par message, jamais nos
// messages en français, coût écrit, purge par date. Base Postgres jetable locale (SAV_TEST_DATABASE_URL) ; sans elle, la partie base est sautée.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import { garderTraduction, lireTraductions, nosReponsesEnFrancais, purgerTraductions } from './traductions.ts';
import { traduireMessages } from '../jobs/traduction-messages.ts';
import { cleMessageEnFrancais } from '../application/lib/traduction.ts';
import type { ClientEnquete } from '../core/enquete.ts';
import { cleEnvoiTraduit } from '../core/langue-envoi.ts';
import { MODELE_TRADUCTION } from '../core/traduction.ts';
import type { FilGmail } from '../connectors/gmail.ts';

const URL_BASE = /^postgres(ql)?:\/\/[^@]*@(localhost|127\.0\.0\.1)[:/]/.test(process.env.SAV_TEST_DATABASE_URL ?? '') ? process.env.SAV_TEST_DATABASE_URL : undefined;

const message = (id: string, texte: string) => ({ id, labelIds: [], date: Date.parse('2026-12-15T10:00:00Z'), entetes: {}, de: { nom: null, adresse: 'cliente@exemple.test' }, repondreA: null, a: [], objet: 'Commande', texte }) as any;

describe('traductions sur base réelle', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(async () => { base = ouvrir(URL_BASE!); await base.sql`truncate traductions`; await base.sql`delete from appels_ia where usage = 'traduction'`; });
  after(async () => { await base.fermer(); });

  it('collecte : un appel par message étranger, aucun pour le français, rien de retraduit ; coût écrit ; clé refusée par la base hors forme', async () => {
    let appels = 0;
    const client: ClientEnquete = {
      messages: {
        create: async () => {
          appels++;
          return { stop_reason: 'end_turn', usage: { input_tokens: 100, output_tokens: 30 }, content: [{ type: 'text', text: JSON.stringify({ langue_source: 'es', traduction: 'Bonjour, je n’ai pas encore reçu ma commande 4521.' }) }] };
        },
      },
    };
    const fils: FilGmail[] = [{ id: 'fil1', messages: [
      message('m1', 'Hola, todavía no he recibido mi pedido 4521.'),
      message('m2', 'Bonjour, votre commande est partie ce matin, vous recevrez le suivi bientôt.'),
    ] }];
    assert.deepEqual(await traduireMessages(base.db, client, fils), { traduits: 1, echecs: 0 });
    assert.deepEqual(await traduireMessages(base.db, client, fils), { traduits: 0, echecs: 0 });
    assert.equal(appels, 1);
    const cle = cleMessageEnFrancais('Hola, todavía no he recibido mi pedido 4521.');
    const t = (await lireTraductions(base.db, [cle, 'pas une clé'])).get(cle);
    assert.deepEqual(t, { langueSource: 'es', vers: 'fr', texte: 'Bonjour, je n’ai pas encore reçu ma commande 4521.' });
    const [{ n }] = await base.sql`select count(*)::int as n from appels_ia where usage = 'traduction' and modele = ${MODELE_TRADUCTION}`;
    assert.equal(n, 1);
    assert.equal(await garderTraduction(base.db, 'message:abc:fr', { langueSource: 'es', vers: 'fr', texte: 'x' }), false);
    await assert.rejects(base.sql`insert into traductions (cle, langue_source, vers, traduction) values ('autre:1', 'es', 'fr', 'x')`);
  });

  it('LANGUE-CLIENTE-1230 : notre réponse partie traduite, retrouvée par son identifiant Gmail, reprend le français écrit par le service, sans appel d\'IA', async () => {
    await base.sql`truncate traductions`;
    await base.sql`truncate envois, decisions, passages, dossiers restart identity cascade`;
    const interdit: ClientEnquete = { messages: { create: async () => { throw new Error('aucun appel attendu'); } } };
    const parti = 'Nuestros cursos se presentan en la página de nuestra web, también para principiantes.';
    const origine = { langueSource: 'es', vers: 'fr', texte: 'Nos formations sont présentées sur notre site, débutantes comprises.' };
    await base.sql`insert into passages (mode, statut) values ('envoi', 'reussi')`;
    await base.sql`insert into fils (id, etat) values ('fil9', 'NOUVEAU') on conflict do nothing`;
    const [d] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, motif, regle, actions, urgente) values (1, 'fil9', 'c1', 'v', 'exception', 'exception', 'x', 'x', '[]'::jsonb, false) returning id`;
    await base.sql`insert into envois (passage_id, decision_id, fil_id, message_gmail, code_message, modele, message_id, gmail_message_id, statut, au_plus_tot) values (1, ${d!.id}, 'fil9', 'c1', 'T7', 'x', '<choisi@exemple.test>', 'n1', 'envoye', now())`;
    await garderTraduction(base.db, cleEnvoiTraduit('<choisi@exemple.test>'), origine);
    // Gmail a remplacé notre Message-ID : seul l'identifiant du message relie les deux.
    const fil: FilGmail = { id: 'fil9', messages: [{ ...message('n1', parti), labelIds: ['SENT'], entetes: { 'message-id': '<remplace@mail.gmail.com>' } }] };
    assert.equal((await nosReponsesEnFrancais(base.db, fil)).messages[0]!.texte, origine.texte);
    assert.deepEqual(await traduireMessages(base.db, interdit, [fil]), { traduits: 0, echecs: 0 });
    const cle = cleMessageEnFrancais(parti);
    assert.deepEqual((await lireTraductions(base.db, [cle])).get(cle), origine);
    // Partie en français après un essai traduit : son texte est lu tel quel, l'ancien gardé ne le remplace pas.
    const enFrancais: FilGmail = { ...fil, messages: [{ ...fil.messages[0]!, texte: 'Bonjour, votre colis est parti ce matin, nous vous remercions pour votre patience.' }] };
    assert.equal(await nosReponsesEnFrancais(base.db, enFrancais), enFrancais);
  });


  it('un n° changé par le modèle : rien gardé, échec compté', async () => {
    await base.sql`truncate traductions`;
    let appels = 0;
    const faux: ClientEnquete = { messages: { create: async () => { appels++; return { stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'text', text: JSON.stringify({ langue_source: 'en', traduction: 'Commande 999' }) }] }; } } };
    const fils: FilGmail[] = [{ id: 'fil2', messages: [message('a', 'Hello, my order 123 has not arrived yet.'), message('b', 'Hello again, my order 124 is still missing.')] }];
    assert.deepEqual(await traduireMessages(base.db, faux, fils), { traduits: 0, echecs: 2 });
    assert.equal(appels, 2);
    const [{ n }] = await base.sql`select count(*)::int as n from traductions`;
    assert.equal(n, 0);
  });

  it('purge : seules les traductions de plus de 30 jours partent', async () => {
    await base.sql`truncate traductions`;
    const maintenant = new Date('2026-12-15T12:00:00Z');
    await garderTraduction(base.db, `message:${'a'.repeat(40)}:fr`, { langueSource: 'en', vers: 'fr', texte: 'ancienne' }, new Date('2026-11-01T00:00:00Z'));
    await garderTraduction(base.db, `message:${'b'.repeat(40)}:fr`, { langueSource: 'en', vers: 'fr', texte: 'récente' }, new Date('2026-12-10T00:00:00Z'));
    assert.equal(await purgerTraductions(base.db, maintenant), 1);
    assert.equal((await lireTraductions(base.db, [`message:${'b'.repeat(40)}:fr`])).size, 1);
  });
});
