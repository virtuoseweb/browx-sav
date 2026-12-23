// Réponses types Futurlog : chaque modèle de ticket (F1 à F9) donne un objet et un texte ; les variables connues sont remplies, les autres
// deviennent « [à compléter : …] », que l'envoi refuse.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { MODELES_CATALOGUE } from '../../core/catalogue-modeles.ts';
import { CODES_TICKET, fichierDuModele } from '../../core/modeles.ts';
import type { CodeModele } from '../../core/modeles.ts';
import { resteACompleter } from '../../core/a-completer.ts';
import { CHAMPS_FUTURLOG, EXEMPLE_FUTURLOG, champsInconnus, remplirFuturlog, sujetEtTexte } from './modeles-futurlog.ts';

const codes = [...new Set([...CODES_TICKET, ...MODELES_CATALOGUE.filter((m) => m.role === 'ticket').map((m) => m.code)])];
const md = (c: string) => readFileSync(new URL(`../../templates/${fichierDuModele(c as CodeModele)}`, import.meta.url), 'utf8');

describe('réponses types Futurlog', () => {
  it('chaque modèle de ticket donne un objet et un texte', () => {
    assert.ok(codes.length >= 9, String(codes.length));
    for (const c of codes) {
      const r = sujetEtTexte(md(c));
      assert.ok(r !== null && r.sujet !== '' && r.texte !== '', c);
      assert.ok(!r.texte.includes('```'), c);
    }
  });
  it('remplit le n° de commande sans « # », le suivi et le ticket ; le reste est à compléter', () => {
    const v = { numero_commande: '#19446', numero_suivi: '84154908', transporteur: 'Mondial Relay', numero_ticket: '556677' };
    assert.equal(remplirFuturlog('{order_number} - Où est le colis ? {tracking_number}', v), '19446 - Où est le colis ? 84154908');
    assert.equal(remplirFuturlog('Ticket {numero_ticket} – SKU {sku}', v), 'Ticket 556677 – SKU [à compléter : référence du produit]');
    assert.ok(resteACompleter(remplirFuturlog('SKU {sku}', v)));
    assert.ok(!resteACompleter(remplirFuturlog('Commande {numero_commande}', v)));
    assert.equal(remplirFuturlog('{numero_suivi}', { ...v, numero_suivi: null }), '[à compléter : n° de suivi]');
  });
  it('F1 posé dans l’application porte le n° de commande et le n° de suivi', () => {
    assert.match(sujetEtTexte(md('F1'))!.texte, /\nNuméro de commande : \{order_number\}\nN° de suivi : \{tracking_number\}$/);
  });
  it('un champ que rien ne remplit est nommé ; ceux des modèles de départ et de l’éditeur sont tous connus', () => {
    assert.deepEqual(champsInconnus('{numero_commande} {numéro} {Nom client} {numéro}'), ['{numéro}', '{Nom client}']);
    for (const c of codes) { const r = sujetEtTexte(md(c))!; assert.deepEqual(champsInconnus(`${r.sujet}\n${r.texte}`), [], c); }
    for (const c of CHAMPS_FUTURLOG) {
      assert.deepEqual(champsInconnus(`{${c.nom}}`), []);
      assert.equal(resteACompleter(remplirFuturlog(`{${c.nom}}`, EXEMPLE_FUTURLOG)), !c.seul, c.nom);
    }
  });
});
