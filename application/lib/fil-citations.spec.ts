// Texte propre, citation et e-mail d'origine (node --test, `npm test` dans application/) : fils synthétiques en français, anglais et espagnol,
// ordre chronologique, aucun message perdu ni doublé.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { MessageDeLaConversation, MessageLu } from './conversation.ts';
import { enteteLaPlusAncienne, filAvecOrigine, lireEntete, natureOrigine, separerCitation } from './fil-citations.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';
import { FIL, dateCitee } from './vocabulaire-fil.ts';

const FACTURE = 'https://track.pstmrk.it/3s/boutique.example.test%2Fapps%2Fdownload%3Ftemplate_type%3Dinvoice%26ids%3D8793199411536/Yvrc/AQ';
const ES = `Quisiera saber dónde se encuentra mi pedido\n\nEl El vie, 6 nov 2026 a las 22:07, Brow.X Professionnel <sender@example.test>\nescribió:\n\n> Hola Ana,\n>\n> ¡Muchas gracias por tu pedido!\n> Descargar mi factura\n> <${FACTURE}>\n`;
const FR = 'Où est mon colis ?\n\nLe ven. 6 nov. 2026 à 22:07, Boutique <noreply@example.test> a écrit :\n> Merci pour votre commande\n> Votre facture est disponible';
const EN = 'Where is my order?\n\nOn Fri, Nov 6, 2026 at 10:07 PM Shop Team <shop@example.test> wrote:\n> Your order has shipped\n> Track it here';

type M = MessageLu & { texte: string };
const lu = (id: string, date: number, texte: string): MessageDeLaConversation<M> => ({
  message: { id, date, filId: 'f1', adresse: 'a@example.test', brouillon: false, texte }, auteur: { de: 'cliente' },
});
const nous = (id: string, date: number, texte: string): MessageDeLaConversation<M> => ({ ...lu(id, date, texte), auteur: { de: 'nous', par: 'gmail' } });
const NOV9 = Date.UTC(2026, 10, 9, 12, 47);
const NOV10 = Date.UTC(2026, 10, 10, 9, 0);

describe('separerCitation', () => {
  for (const [langue, t, propre] of [['espagnol', ES, 'Quisiera saber dónde se encuentra mi pedido'], ['français', FR, 'Où est mon colis ?'], ['anglais', EN, 'Where is my order?']] as const) {
    it(`sépare le texte propre de la citation (${langue}) sans rien perdre`, () => {
      const s = separerCitation(t);
      assert.equal(s.propre, propre);
      assert.ok(s.cite !== null && !/^\s*>/m.test(s.cite));
      assert.ok(/(escribió|a écrit|wrote)/.test(s.cite!), 'l’en-tête reste dans la citation');
    });
  }
  it('allemand et italien', () => {
    assert.equal(separerCitation('Hallo\n\nAm 06.11.2026 um 22:07 schrieb Shop <s@example.test>:\n> Danke').propre, 'Hallo');
    assert.equal(separerCitation('Ciao\n\nIl giorno ven 6 nov 2026 alle 22:07 Shop <s@example.test> ha scritto:\n> Grazie').propre, 'Ciao');
  });
  it('lignes « > » seules', () => assert.deepEqual(separerCitation('Bonjour\n> a\n> b'), { propre: 'Bonjour', cite: 'a\nb' }));
  it('un message sans citation reste entier', () => assert.deepEqual(separerCitation('Bonjour\nMerci'), { propre: 'Bonjour\nMerci', cite: null }));
  it('un texte non cité écrit après la citation reste dans le message (rien de caché)', () => {
    const t = 'Début\n> cité\nMa vraie réponse en dessous';
    assert.deepEqual(separerCitation(t), { propre: t, cite: null });
  });
  it('un message entièrement cité n’est pas vidé', () => assert.deepEqual(separerCitation('> seulement'), { propre: '> seulement', cite: null }));
});

describe('lireEntete', () => {
  it('date, heure et expéditeur multilingues', () => {
    assert.deepEqual(lireEntete('El El vie, 6 nov 2026 a las 22:07, Brow.X Professionnel <s@example.test> escribió:'), { jour: 6, mois: 11, annee: 2026, heure: 22, minute: 7, expediteur: 'Brow.X Professionnel', adresse: 's@example.test' });
    assert.deepEqual(lireEntete('On Fri, Nov 6, 2026 at 10:07 PM Shop Team <s@example.test> wrote:'), { jour: 6, mois: 11, annee: 2026, heure: 22, minute: 7, expediteur: 'Shop Team', adresse: 's@example.test' });
    assert.deepEqual(lireEntete('Le ven. 1 déc. 2026 à 08h05, Boutique <s@example.test> a écrit :'), { jour: 1, mois: 12, annee: 2026, heure: 8, minute: 5, expediteur: 'Boutique', adresse: 's@example.test' });
  });
  it('« mar » (mardi) devant le jour ne se prend pas pour mars', () => {
    assert.equal(lireEntete('El mar, 3 nov 2026 a las 9:00, X <s@example.test> escribió:')?.mois, 11);
  });
  it('sans date lisible : null', () => assert.equal(lireEntete('Le jour d’avant, X a écrit :'), null));
  it('la citation la plus profonde l’emporte', () => {
    const e = enteteLaPlusAncienne('Le 9 nov. 2026 à 10:00, A <a@example.test> a écrit :\n> Le 6 nov. 2026 à 22:07, B <b@example.test> a écrit :\n> > Facture');
    assert.equal(e?.jour, 6);
  });
});

describe('natureOrigine', () => {
  it('indices fermés', () => {
    assert.equal(natureOrigine(`Descargar mi factura ${FACTURE}`), 'facture');
    assert.equal(natureOrigine('Your invoice is ready'), 'facture');
    assert.equal(natureOrigine('Votre commande a été expédiée'), 'expedition');
    assert.equal(natureOrigine('Merci pour votre commande'), 'confirmation');
    assert.equal(natureOrigine('Bonjour, ça va ?'), 'inconnue');
  });
});

describe('filAvecOrigine', () => {
  it('cas réel : l’e-mail de la boutique devient le premier élément, la demande ne porte que son texte propre', () => {
    const fil = filAvecOrigine([lu('m1', NOV9, ES), nous('m2', NOV10, 'Voici votre suivi : https://tracking.futurlog.com/B/16724/1/2')]);
    assert.deepEqual(fil.map((x) => x.genre), ['origine', 'message', 'message']);
    const o = fil[0]!;
    assert.ok(o.genre === 'origine');
    assert.equal(o.nature, 'facture');
    assert.equal(o.le.toISOString(), '2026-11-06T22:07:00.000Z');
    assert.equal(FIL.origine(o.nature, dateCitee(o.entete), false), 'Elle répond à cet e-mail de la boutique (facture du 6 nov.)');
    assert.ok(o.texte.includes('Descargar mi factura') && o.texte.includes(FACTURE));
    const m = fil[1]!;
    assert.ok(m.genre === 'message');
    assert.equal(m.propre, 'Quisiera saber dónde se encuentra mi pedido');
    assert.equal(m.cite, null, 'la citation n’est portée qu’une fois, par l’origine');
  });
  it('chronologique, un seul élément par message, aucun perdu (français, anglais, espagnol)', () => {
    for (const t of [ES, FR, EN]) {
      const fil = filAvecOrigine([lu('m1', NOV9, t), nous('m2', NOV10, 'Réponse'), lu('m3', NOV10 + 3600_000, 'Merci\n> Réponse')]);
      const dates = fil.map((x) => (x.genre === 'origine' ? x.le.getTime() : x.m.message.date));
      assert.deepEqual([...dates].sort((a, b) => a - b), dates);
      assert.deepEqual(fil.flatMap((x) => (x.genre === 'message' ? [x.m.message.id] : [])), ['m1', 'm2', 'm3']);
      assert.equal(fil.filter((x) => x.genre === 'origine').length, 1);
      assert.equal(fil[3]!.genre === 'message' && fil[3]!.cite, 'Réponse', 'une citation ultérieure reste repliée sous son message');
    }
  });
  it('sans en-tête lisible : un e-mail précédent, placé juste avant le message', () => {
    const fil = filAvecOrigine([lu('m1', NOV9, 'Bonjour\n> quelque chose')]);
    const o = fil[0]!;
    assert.ok(o.genre === 'origine');
    assert.equal(o.nature, 'inconnue');
    assert.equal(o.le.getTime(), NOV9 - 1);
    assert.equal(FIL.origine(o.nature, dateCitee(o.entete), false), 'Elle répond à un e-mail précédent');
  });
  it('un en-tête daté après le message est ramené avant lui', () => {
    const fil = filAvecOrigine([lu('m1', NOV9, 'Salut\n\nLe 20 nov. 2026 à 10:00, X <x@example.test> a écrit :\n> a')]);
    assert.ok(fil[0]!.genre === 'origine' && fil[0]!.le.getTime() < NOV9);
  });
  it('pas de citation : aucun élément d’origine', () => {
    assert.deepEqual(filAvecOrigine([lu('m1', NOV9, 'Bonjour')]).map((x) => x.genre), ['message']);
  });
  it('notre message en premier : formulation neutre', () => {
    assert.equal(FIL.origine('facture', '6 nov.', true), 'Notre message répond à cet e-mail de la boutique (facture du 6 nov.)');
  });
});

describe('l’origine n’est « de la boutique » que si l’expéditeur cité n’est pas un participant du fil', () => {
  const CLIENTE_CITEE = 'Le 2 nov. 2026 à 10:00, Marie Dupont <marie@example.test> a écrit :\n> je n’ai pas reçu ma facture, mon colis n’est pas expédié';
  const deMarie = (texte: string) => { const m = lu('m1', NOV9, texte); return { ...m, message: { ...m.message, adresse: 'marie@example.test' } }; };
  const natureEtEtiquette = (fil: ReturnType<typeof filAvecOrigine>) => {
    const o = fil[0]!;
    assert.ok(o.genre === 'origine');
    return [o.nature, FIL.origine(o.nature, dateCitee(o.entete), o.par === 'nous')];
  };
  it('la cliente cite son propre e-mail (adresse d’un message du fil) : pas « de la boutique »', () => {
    const fil = filAvecOrigine([deMarie(`Toujours rien\n\n${CLIENTE_CITEE}`)]);
    assert.deepEqual(natureEtEtiquette(fil), ['inconnue', 'Elle répond à un e-mail précédent (du 2 nov.)']);
  });
  it('notre premier message cite la cliente, connue seulement par le dossier (prédicat) : pas « de la boutique »', () => {
    const t = 'Bonjour, voici le suivi\n\nLe 9 nov. 2026 à 10:00, Marie Dupont <marie@example.test> a écrit :\n> Mon colis n’a pas été expédié';
    const fil = filAvecOrigine([nous('m1', NOV10, t)], (a) => a === 'marie@example.test');
    assert.deepEqual(natureEtEtiquette(fil), ['inconnue', 'Notre message répond à un e-mail précédent (du 9 nov.)']);
  });
  it('la casse de l’adresse ne change rien', () => {
    const fil = filAvecOrigine([deMarie(`Toujours rien\n\n${CLIENTE_CITEE.replace('marie@', 'Marie@')}`)]);
    assert.equal(natureEtEtiquette(fil)[0], 'inconnue');
  });
  it('un expéditeur étranger au fil (la boutique) reste « de la boutique »', () => {
    assert.equal(natureEtEtiquette(filAvecOrigine([lu('m1', NOV9, ES)]))[0], 'facture');
  });
});

describe('vocabulaire', () => {
  it('aucun mot interdit à l’équipe', () => {
    const textes = [FIL.voirCite, FIL.deLaPart('X'), FIL.ecritLe('6 nov.'), FIL.origine('facture', '6 nov.', false), FIL.origine('inconnue', null, true), FIL.origine('expedition', null, false), FIL.origine('confirmation', null, false)];
    for (const t of textes) assert.deepEqual(trouverMotsInterdits(t), [], t);
  });
});
