// VOIEC-APPRIS-PLAFOND-1124 (douzième rejeu, 2026-11-24) : au plafond de modèles appris par sujet, le gabarit renforce le modèle non coupé le plus proche
// de sa classe (la réponse simulée compte) ; brouillons à marqueurs regroupés en neutralisant le libellé ; état d'un modèle après une correction de
// l'équipe (activation sans marqueur, accusé de pièce gardé inactif). Fonctions pures, données synthétiques.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CORPS_OK, client, FORMATION, JUGE_OK, redige, reprise } from './banc-redaction.ts';
import {
  accuseDePiece, compteurRedaction, controlerCorrection, deciderNaissance, empreinteGabarit, etatApresCorrection, jaccard, motsDuGabarit, traiterRedaction,
} from './redaction.ts';
import type { Apprentissage, DepotRedaction, ModeleConnu } from './redaction.ts';

const g = (corps: string): string => `Bonjour {prenom},\n\n${corps}`;
const m = (id: number, gabarit: string, p: Partial<ModeleConnu> = {}): ModeleConnu => ({ id, intention: 'autre_sav', socle: 'sans_commande', gabarit, etat: 'actif', ...p });
const SUJETS = ['ventes en gros', 'cartes cadeaux', 'catalogue professionnel', 'programme de fidélité'];
const page = (sujet: string): string => g(`Pour les ${sujet}, toutes les informations utiles sont réunies sur une page dédiée de notre site.`);
const neuf = (gabarit: string, o: { socle?: 'sans_commande' | 'avec_commande'; etat?: 'appris' } = {}) =>
  ({ intention: 'autre_sav', socle: o.socle ?? 'sans_commande', gabarit, ...(o.etat === undefined ? {} : { etat: o.etat }) });

describe('plafond atteint : la réponse compte quand même (renforcer_plafond)', () => {
  const pleins = SUJETS.map((s, i) => m(i + 1, page(s)));
  it('rattaché au modèle non coupé le plus proche de la même classe ; jamais un modèle de plus', () => {
    const proche = g('Les cartes cadeaux se commandent en ligne ; les informations utiles sont sur notre site.');
    assert.deepEqual(deciderNaissance(neuf(proche), pleins, 4), { type: 'renforcer_plafond', id: 2 });
    assert.ok(jaccard(motsDuGabarit(proche), motsDuGabarit(pleins[1]!.gabarit)) < 0.8, 'sous le seuil de renforcement ordinaire');
  });
  it('un modèle coupé n\'est jamais choisi, même le plus proche ; il ne compte pas au plafond', () => {
    const proche = g('Les cartes cadeaux se commandent en ligne ; les informations utiles sont sur notre site.');
    const avecCoupe = [...pleins.map((x) => (x.id === 2 ? { ...x, etat: 'coupe' as const } : x)), m(5, page('conseils de pose'))];
    const n = deciderNaissance(neuf(proche), avecCoupe, 4);
    assert.equal(n.type, 'renforcer_plafond');
    assert.notEqual((n as { id: number }).id, 2);
  });
  it('départage déterministe : Jaccard, puis le plus écrit, puis le plus petit id', () => {
    const a = page('ventes en gros');
    assert.deepEqual(deciderNaissance(neuf(g('Pour toute question, notre équipe vous répond.')), [m(7, a), m(3, a)], 2), { type: 'renforcer_plafond', id: 3 });
    assert.deepEqual(deciderNaissance(neuf(g('Pour toute question, notre équipe vous répond.')), [m(3, a), m(7, a, { occurrences: 4 })], 2), { type: 'renforcer_plafond', id: 7 });
  });
  it('sans candidat de la même classe (autre socle, autre état affirmé, autre activité) : le modèle est créé malgré le plafond (Simon, 2026-11-24), jamais rattaché à une autre classe ni à un modèle coupé', () => {
    const autres = SUJETS.map((s, i) => m(i + 1, page(s), { socle: 'avec_commande' }));
    assert.deepEqual(deciderNaissance(neuf(page('conseils de pose')), [...autres, ...SUJETS.map((s, i) => m(i + 10, page(s), { etat: 'appris' }))], 0), { type: 'creer' });
    assert.deepEqual(deciderNaissance(neuf(page('conseils de pose')), [...pleins.map((x): ModeleConnu => ({ ...x, etat: 'coupe' })), m(9, page('x'), { intention: 'facture' })], 0), { type: 'creer' });
  });
  it('classe inactive : un brouillon à marqueurs au plafond renforce un brouillon inactif, jamais un actif', () => {
    const inactifs = SUJETS.map((s, i) => m(i + 1, g(`Pour les ${s}, le tarif est de [à personnaliser : tarif]. Notre équipe vous répond.`), { etat: 'appris' }));
    const n = deciderNaissance(neuf(g('Les cartes cadeaux coûtent [à personnaliser : prix] ; notre équipe vous répond.'), { etat: 'appris' }), [...inactifs, m(9, page('cartes cadeaux'))], 4);
    assert.deepEqual(n, { type: 'renforcer_plafond', id: 2 });
  });
});

describe('traiterRedaction : au plafond, la simulation porte le code du modèle renforcé', () => {
  const depot = (naissance: string, modeleId: number | null) => {
    const vus: (Apprentissage | null)[] = [];
    const d: DepotRedaction = { deposer: async (_l, a) => { vus.push(a); return { naissance, modeleId }; }, enregistrerAppel: async () => true, reemploi: async () => true };
    return { d, vus };
  };
  const jouer = async (naissance: string, modeleId: number | null) => {
    const { d } = depot(naissance, modeleId);
    const k: string[] = [];
    const codes: string[] = [];
    const { entree, sortie } = reprise();
    const dem = { sortie, entree, message: { objet: 'Question', texte: FORMATION }, texte: FORMATION, noms: [], simulation: { filId: 'f', rang: 1, versionOmbre: 'v' } };
    const issue = await traiterRedaction(d, client(redige(CORPS_OK), JUGE_OK) as never, dem, compteurRedaction(0), (c) => k.push(c), { repondu: (c) => codes.push(c) });
    return { issue, k, codes };
  };
  it('renforcer_plafond : réponse simulée A<id>, comptée redaction_naissance_renforcer_plafond', async () => {
    const r = await jouer('renforcer_plafond', 4);
    assert.equal(r.issue, 'ok');
    assert.deepEqual(r.codes, ['A4']);
    assert.ok(r.k.includes('redaction_naissance_renforcer_plafond') && r.k.includes('redaction_reponse_simulee'), JSON.stringify(r.k));
  });
  it('gardé : plafond sans modèle ou coupé : aucune réponse simulée', async () => {
    for (const n of ['plafond', 'coupe']) {
      const r = await jouer(n, n === 'coupe' ? 3 : null);
      assert.deepEqual(r.codes, [], n);
      assert.ok(r.k.includes(`redaction_reponse_sans_modele_${n}`), JSON.stringify(r.k));
    }
  });
});

describe('brouillons à marqueurs : regroupés en neutralisant le libellé', () => {
  const m1 = g('Nos formations durent [à personnaliser : durée totale de la formation en centre]. Notre équipe reste disponible pour toute question.');
  const m2 = g('Nos formations durent [à personnaliser : nombre de jours]. Notre équipe reste disponible pour toute question.');
  it('même texte, libellés différents : renforcé (avant : Jaccard 0,62, deux brouillons nés séparés)', () => {
    assert.equal(empreinteGabarit('autre_sav', 'sans_commande', m1), empreinteGabarit('autre_sav', 'sans_commande', m2));
    assert.deepEqual(deciderNaissance(neuf(m2, { etat: 'appris' }), [m(1, m1, { etat: 'appris' })]), { type: 'renforcer', id: 1 });
  });
  it('gardé : texte autour différent : créé ; marqueur présent ou absent : jamais la même empreinte', () => {
    const m3 = g('Les frais de retour sont de [à personnaliser : frais de retour]. Notre équipe vous envoie l’étiquette dès réception de votre demande.');
    assert.deepEqual(deciderNaissance(neuf(m3, { etat: 'appris' }), [m(1, m1, { etat: 'appris' })]), { type: 'creer' });
    assert.notEqual(empreinteGabarit('autre_sav', 'sans_commande', m1), empreinteGabarit('autre_sav', 'sans_commande', g('Nos formations durent. Notre équipe reste disponible pour toute question.')));
  });
  it('un gabarit sans marqueur garde l\'empreinte d\'avant (valeur figée, relue sur le code de HEAD 96bd8fd)', () => {
    assert.equal(empreinteGabarit('autre_sav', 'sans_commande', g(CORPS_OK)), 'e0e628bcee2787145cc12bd11bc7e5410dbffbc923685769f00278dffff9bd3d');
  });
});

describe('état après une correction de l\'équipe (VOIEC-APPRIS-ACTIVATION)', () => {
  const marque = g('Nos formations durent [à personnaliser : durée de la formation]. Notre équipe reste disponible pour toute question.');
  const corrige = g('Nos formations durent deux jours. Notre équipe reste disponible pour toute question.');
  const encore = g('Nos formations durent [à personnaliser : nombre de jours]. Notre équipe reste disponible pour toute question.');
  const piece = g('Merci pour la photo jointe, notre équipe la vérifie. [à personnaliser : suite donnée]');
  it('né inactif par ses marqueurs, corrigé sans marqueur : actif (essayé en observation)', () => {
    assert.equal(etatApresCorrection({ etat: 'appris', gabarit: marque }, corrige, false), 'actif');
  });
  it('gardé : un marqueur reste, une forme de marqueur tapée à la main, un accusé de pièce : inactif', () => {
    assert.equal(etatApresCorrection({ etat: 'appris', gabarit: marque }, encore, false), 'appris');
    assert.equal(etatApresCorrection({ etat: 'appris', gabarit: marque }, g('Nos formations durent [a personnaliser]. Notre équipe vous répond.'), false), 'appris');
    assert.equal(etatApresCorrection({ etat: 'appris', gabarit: marque }, g('Merci pour la photo jointe, notre équipe la vérifie.'), false), 'appris');
  });
  it('accusé de pièce né inactif : reste inactif, même corrigé sans marqueur ni accusé (trace en base ou texte d\'avant)', () => {
    assert.equal(etatApresCorrection({ etat: 'appris', gabarit: marque }, corrige, true), 'appris', 'trace piece_recue en base');
    assert.equal(etatApresCorrection({ etat: 'appris', gabarit: piece }, corrige, false), 'appris', 'accusé dans le texte d\'avant');
    assert.equal(etatApresCorrection({ etat: 'appris', gabarit: g('Merci pour la photo jointe, notre équipe la vérifie.') }, corrige, false), 'appris', 'sans marqueur : rien à activer');
  });
  it('actif corrigé : reste actif sans marqueur, redevient inactif avec un marqueur ; coupé reste coupé', () => {
    assert.equal(etatApresCorrection({ etat: 'actif', gabarit: corrige }, corrige, false), 'actif');
    assert.equal(etatApresCorrection({ etat: 'actif', gabarit: corrige }, encore, false), 'appris');
    assert.equal(etatApresCorrection({ etat: 'coupe', gabarit: marque }, corrige, false), 'coupe');
  });
  it('accusé de pièce lu par la même expression que le contrôle ; « bien reçu votre photo » refusé à la correction (aucun fait de pièce)', () => {
    assert.equal(accuseDePiece(g('Nous avons bien reçu votre photo, notre équipe la vérifie.')), true);
    assert.equal(accuseDePiece(corrige), false);
    assert.equal(accuseDePiece(corrige), false, 'lecture sans état d\'un appel à l\'autre');
    const r = controlerCorrection({ acte: 'information', socle: 'sans_commande' }, g('Nous avons bien reçu votre photo, notre équipe la vérifie.'));
    assert.deepEqual(r, { ok: false, regles: ['etat_non_etaye', 'etat_recu'] });
  });
});
