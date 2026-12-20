// Corrections de l'équipe appliquées en ombre (CONSIGNES-OMBRE-1215) : cas semblable par clé de codes, exemple contraire bloquant, sécurité intouchable,
// route du jour toujours l'exception ; main ne pose jamais les corrections.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { appliquerConsigne, cleDeCas, cleFine, consignesApplicables, contexteDeCas, jugementsProches } from './consignes-equipe.ts';
import type { CommandeLue, Entree, Sortie } from './route/types.ts';

const sortie = (p: Partial<Sortie> = {}): Sortie => ({
  route: 'exception', routeAujourdhui: 'exception', modele: null, codeMessage: null, actions: [], urgente: false, motif: 'veto_t9_vocabulaire', regle: '§5.3 T9',
  prenom: null, variante: null, envoiAuPlusTot: null, diagnostic: { etape: 't9', sansClassifieur: false, numerosStricts: [], numeroRetenu: null, numeroFaible: false, familles: [], signaux: [], identiteConfirmee: null },
  ...p,
});
const CTX = 'commande=e55;expedition=fulfilled;transporteur=colisprive;immobile=8-14;livree=-;message=premier;familles=-';
const CLE = cleFine('veto_t9_vocabulaire', 'suivi_colis', 'suivi_colis', CTX);
const VALIDES = new Set(['T9', 'T10', 'T12']);

describe('corrections de l’équipe en ombre', () => {
  it('préférer : un cas semblable reçoit le modèle, route du jour l’exception ; un autre cas ne change pas', () => {
    const { actives } = consignesApplicables([{ id: 3, cle: CLE, sens: 'preferer', code: 'T12' }], []);
    const vus: string[] = [];
    const s = appliquerConsigne(sortie(), CLE, actives, VALIDES, (n) => vus.push(n));
    assert.deepEqual([s.route, s.routeAujourdhui, s.codeMessage, s.motif, s.regle], ['modele_brow_x', 'exception', 'T12', 'consigne_preferer', 'consigne 3']);
    assert.deepEqual(vus, ['consigne_preferer']);
    const base = sortie();
    assert.equal(appliquerConsigne(base, cleFine('veto_t9_vocabulaire', 'retractation', 'retractation', CTX), actives, VALIDES), base);
    // Un code hors catalogue n'est jamais posé.
    const horsCatalogue = consignesApplicables([{ id: 4, cle: CLE, sens: 'preferer', code: 'T999' }], []).actives;
    assert.equal(appliquerConsigne(sortie(), CLE, horsCatalogue, VALIDES).route, 'exception');
  });
  it('exclure et laisser : la demande revient à l’équipe, sans geste', () => {
    const ex = consignesApplicables([{ id: 5, cle: CLE, sens: 'exclure', code: 'T10' }], []).actives;
    const s = appliquerConsigne(sortie({ route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', codeMessage: 'T10', actions: ['ticket_reclamation' as never] }), CLE, ex, VALIDES);
    assert.deepEqual([s.route, s.routeAujourdhui, s.codeMessage, s.actions.length, s.motif], ['exception', 'exception', null, 0, 'consigne_exclure']);
    const la = consignesApplicables([{ id: 6, cle: CLE, sens: 'laisser', code: null }], []).actives;
    assert.equal(appliquerConsigne(sortie({ route: 'modele_brow_x', codeMessage: 'T12' }), CLE, la, VALIDES).motif, 'consigne_laisser');
  });
  it('un exemple « C’est juste » contraire bloque la correction ; la plus récente l’emporte ; la sécurité reste intouchable', () => {
    const r = consignesApplicables([{ id: 7, cle: CLE, sens: 'preferer', code: 'T12' }], [{ cle: CLE, route: 'exception', code: null }]);
    assert.equal(r.actives.size, 0);
    assert.equal(r.bloquees.get(7), 'exemple_contraire');
    const deux = consignesApplicables([{ id: 9, cle: CLE, sens: 'preferer', code: 'T10' }, { id: 8, cle: CLE, sens: 'preferer', code: 'T12' }], []);
    assert.equal(deux.actives.get(CLE)?.id, 9);
    assert.equal(consignesApplicables([{ id: 10, cle: cleFine('veto_sante', null, null, CTX), sens: 'preferer', code: 'T12' }], []).bloquees.get(10), 'securite');
  });
  it('contexte fin : même sujet, contexte différent, aucune correction appliquée ; carte sans contexte jamais appliquée', () => {
    const { actives } = consignesApplicables([{ id: 3, cle: CLE, sens: 'preferer', code: 'T12' }], []);
    const autre = cleFine('veto_t9_vocabulaire', 'suivi_colis', 'suivi_colis', CTX.replace('immobile=8-14', 'immobile=0-3'));
    assert.equal(appliquerConsigne(sortie(), autre, actives, VALIDES).route, 'exception');
    const sans = consignesApplicables([{ id: 11, cle: cleDeCas('veto_t9_vocabulaire', 'suivi_colis', 'suivi_colis'), sens: 'preferer', code: 'T12' }], []);
    assert.deepEqual([sans.actives.size, sans.bloquees.get(11)], [0, 'contexte_inconnu']);
  });
  it('contexteDeCas : codes de la commande retenue, tranches de délai, premier message, familles triées ; null sans entrée', () => {
    const c = { etat: 55, fulfillment: 'FULFILLED', carrierCode: 'Colis Privé', immobileJO: 9, livreeIlYaJours: null, annulee: false, remboursement: false } as unknown as CommandeLue;
    const e = { commandes: { '#18496': c }, fil: { messagesSortants: 0 } } as unknown as Entree;
    const s = sortie({ diagnostic: { ...sortie().diagnostic, numeroRetenu: '#18496', familles: ['retard', 'colis'] } });
    assert.equal(contexteDeCas(s, e), 'commande=e55;expedition=fulfilled;transporteur=colisprive;immobile=8-14;livree=-;message=premier;familles=colis+retard');
    assert.equal(contexteDeCas(s, null), null);
    assert.match(contexteDeCas(sortie(), e)!, /^commande=aucune;/);
  });
  it('jugements proches : même contexte d’abord, un champ différent nommé, deux champs différents écartés', () => {
    const un = cleFine('veto_t9_vocabulaire', 'suivi_colis', 'suivi_colis', CTX.replace('transporteur=colisprive', 'transporteur=ups'));
    const deux = cleFine('veto_t9_vocabulaire', 'suivi_colis', 'suivi_colis', CTX.replace('transporteur=colisprive', 'transporteur=ups').replace('message=premier', 'message=suite'));
    const j = jugementsProches(CLE, [{ id: 1, cle: un, sens: 'preferer', code: 'T11' }, { id: 2, cle: deux, sens: 'laisser', code: null }], [{ cle: CLE, route: 'modele_brow_x', code: 'T12' }]);
    assert.deepEqual(j, ["- réponse jugée juste par l'équipe (même contexte) : réponse T12", "- correction de l'équipe (diffère : transporteur=ups) : répondre par T11"]);
    assert.deepEqual(jugementsProches(cleDeCas('veto_t9_vocabulaire', 'suivi_colis', 'suivi_colis'), [{ id: 1, cle: un, sens: 'preferer', code: 'T11' }], []), []);
  });
  it('main ne pose que les corrections fermantes ; l’ombre les lit toutes', () => {
    const source = readFileSync(new URL('../jobs/passage.ts', import.meta.url), 'utf8');
    // AVIS-REEL-1220 : main ne pose que les corrections FERMANTES (consignesDuPassageReel), jamais « préférer », jamais les jugements du recours.
    const corps = source.slice(source.indexOf('async function main('));
    assert.deepEqual(corps.match(/\bconsignes\s*:[^\n]*/g), ['consignes: avisLus };']);
    assert.match(corps, /const avisLus = await \(await import\('\.\/avis-fermants\.ts'\)\)\.consignesDuPassageReel\(base\.db, \{ rejeu, campagne: campagneCible \}\);/);
    assert.match(readFileSync(new URL('../jobs/avis-fermants.ts', import.meta.url), 'utf8'), /filter\(\(\[, c\]\) => c\.sens === 'laisser' \|\| c\.sens === 'exclure'\)/);
    assert.match(readFileSync(new URL('../jobs/ombre-humain.ts', import.meta.url), 'utf8'), /consignes: \{ actives/);
  });
});

describe('recours : jugements de l’équipe dans la demande', () => {
  it('le bloc <jugements_equipe> n’apparaît qu’avec des jugements', async () => {
    const { contenuRecours } = await import('./recours.ts');
    const sans = contenuRecours({ objet: 'o', texte: 't' }, ['a: b'], [], []);
    assert.equal(sans.includes('<jugements_equipe>'), false);
    const avec = contenuRecours({ objet: 'o', texte: 't' }, ['a: b'], [], [], false, ["- correction de l'équipe (même contexte) : répondre par T12"]);
    assert.match(avec, /<jugements_equipe>\n- correction de l'équipe \(même contexte\) : répondre par T12\n<\/jugements_equipe>/);
  });
});
