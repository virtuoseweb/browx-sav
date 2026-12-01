// Fusion de deux modèles en un message (directive du 2026-11-23) : une salutation, les deux corps, une fin, une signature ; aucun mot ajouté.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { composerMessage, decouper, sortieFusionnee } from './fusion.ts';
import type { Sortie } from './route/types.ts';
import { SIGNATURE_MODELE, rendreMessage } from './modeles.ts';

const v = { prenom: 'Camille', numero_commande: '#15400' };
describe('composerMessage', () => {
  it('T2 et T15 : une salutation, une signature, les deux corps, chaque phrase tirée d\'un des deux modèles', () => {
    const a = rendreMessage('T2', v).corps;
    const b = rendreMessage('T15', v).corps;
    const m = composerMessage(a, b)!;
    assert.ok(m !== null);
    assert.equal(m.split(SIGNATURE_MODELE).length - 1, 1, 'une seule signature');
    assert.equal((m.match(/^Bonjour/gm) ?? []).length, 1, 'une seule salutation');
    for (const p of [...decouper(a).corps, ...decouper(b).corps]) assert.ok(m.includes(p), `corps gardé : ${p.slice(0, 40)}`);
    const sources = `${a}\n\n${b}`;
    for (const p of m.split('\n\n')) assert.ok(sources.includes(p), `aucun mot ajouté : ${p.slice(0, 40)}`);
    assert.ok(!m.includes('À très bientôt,\n\nNotre équipe') && m.indexOf('À très bientôt') === -1, 'la formule de fin du premier ne coupe pas le message');
  });
  it('un texte non signé (hors modèle) : aucune fusion', () => {
    assert.equal(composerMessage('Bonjour,\n\nTexte libre.', rendreMessage('T15', v).corps), null);
  });
});

// Message à deux vraies demandes (Simon, 2026-12-01, point 21) : la sortie fusionnée, construite par core/fusion.ts depuis les deux demandes routées seules.
describe('sortieFusionnee', () => {
  const sortie = (p: Partial<Sortie>): Sortie => ({ route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', modele: 'm', codeMessage: 'T11', actions: [], urgente: false, motif: 'm', regle: 'r',
    prenom: 'Camille', variante: null, envoiAuPlusTot: null, diagnostic: {}, ...p }) as unknown as Sortie;
  const exc = sortie({ route: 'exception', routeAujourdhui: 'exception', codeMessage: null, modele: null, motif: 'fusion_deux_demandes', regle: 'fusion',
    diagnostic: { fusion: { codes: ['T11', 'T3'], intentions: ['suivi_colis', 'retractation'], motifs: ['x', 'y'] }, suite: { type: 'nouvelle_demande', source: 'ia', issue: 'equipe' } } as never });
  const a = sortie({}); const b = sortie({ route: 'flux_2', routeAujourdhui: 'flux_2', codeMessage: 'T3' });
  it('route, modèle, premier code et prénom de la première demande ; motif et règle de la fusion ; trace des deux codes et motifs ; issue de suite traitée', () => {
    const s = sortieFusionnee(exc, a, b, true);
    assert.deepEqual([s.route, s.codeMessage, s.modele, s.prenom, s.motif, s.regle], ['modele_brow_x', 'T11', 'm', 'Camille', 'fusion_deux_demandes', 'fusion']);
    assert.deepEqual(s.diagnostic.fusion, exc.diagnostic.fusion);
    assert.equal(s.diagnostic.suite?.issue, 'traitee');
    assert.deepEqual([s.actions, s.urgente, s.variante], [[], false, null]);
  });
  it('route du jour : la réponse fusionnée seulement si suite_envoi est ouvert ET que les deux demandes envoient aujourd\'hui, sinon l\'exception', () => {
    assert.equal(sortieFusionnee(exc, a, b, true).routeAujourdhui, 'modele_brow_x');
    assert.equal(sortieFusionnee(exc, a, b, false).routeAujourdhui, 'exception', 'suite_envoi fermé : aucune réponse partie sans l\'envoi composé');
    assert.equal(sortieFusionnee(exc, a, sortie({ routeAujourdhui: 'exception' }), true).routeAujourdhui, 'exception');
    assert.equal(sortieFusionnee(exc, sortie({ routeAujourdhui: 'exception' }), b, true).routeAujourdhui, 'exception');
  });
  it('envoi au plus tôt : le plus tardif des deux', () => {
    const tot = sortie({ envoiAuPlusTot: '2026-11-10T10:00:00.000Z' }); const tard = sortie({ envoiAuPlusTot: '2026-11-10T17:30:00.000Z' });
    assert.equal(sortieFusionnee(exc, tot, tard, true).envoiAuPlusTot, '2026-11-10T17:30:00.000Z');
    assert.equal(sortieFusionnee(exc, tard, tot, true).envoiAuPlusTot, '2026-11-10T17:30:00.000Z');
    assert.equal(sortieFusionnee(exc, tot, a, true).envoiAuPlusTot, '2026-11-10T10:00:00.000Z');
    assert.equal(sortieFusionnee(exc, a, a, true).envoiAuPlusTot, null);
  });
});
