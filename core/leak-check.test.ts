import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { anonymize, collectNames } from './anonymize.ts';
import { CATEGORIES, compteursVides, correspondances, detailsFinDeMessage, detailsNomsProbables, DETECTES, scan, somme } from './leak-check.ts';
import { estOrdinaire, MOTS_ORDINAIRES } from './mots-ordinaires.ts';

const BRUT = [
  'Écrire à martine.testeur@exemple.invalid ou appeler le 06 12 34 56 78.',
  'IBAN FR76 3000 6000 0112 3456 7890 189, adresse 12 rue des Lilas, 75011 Paris.',
  'Suivi 6A12345678901, commande #15356 puis commande n°15400. Martine Testeur.',
  'Via Roma 7 Roma. Bonjour Paulette, merci.',
].join('\n');
const NOMS = ['Martine Testeur'];

test('scan détecte chaque catégorie sur un texte brut', () => {
  const c = scan(BRUT, NOMS);
  for (const k of CATEGORIES.filter((x) => x !== 'fin_de_message')) assert.ok(c[k] > 0, `catégorie non détectée : ${k}`);
});

test('scan vaut zéro sur le texte anonymisé', () => {
  const sortie = anonymize(BRUT, collectNames({ from: NOMS }));
  assert.deepEqual(scan(sortie, NOMS), compteursVides(), sortie);
});

test('le contrôle voit un n° de commande au pluriel, à espace de milliers, ou laissé en clair après un n° masqué (2026-11-16)', () => {
  for (const t of ['mes commandes 12 345 et 12 346', 'ma commande 12 345', 'mes commandes [COMMANDE] et 12 346', 'orders 15356']) {
    assert.ok(correspondances(t).commande.length > 0, t);
  }
  assert.equal(correspondances('mes commandes [COMMANDE] et [COMMANDE], 3 articles').commande.length, 0);
});

test('scan ne signale pas les dates ni les marqueurs', () => {
  assert.equal(somme(scan('Le 2026-10-12 14:30, [EMAIL] [TEL] [CP] [SUIVI] [NOM] [URL:dhl.com]', ['Nom'])), 0);
});

test('aucune donnée des fixtures ne survit à l\'anonymisation', () => {
  const { fils } = JSON.parse(readFileSync(new URL('../fixtures/m1/fils.json', import.meta.url), 'utf8')) as {
    fils: Array<{ messages: Array<{ texte?: string[]; html?: string }> }>;
  };
  const noms = collectNames({
    from: ['Martine Testeur', 'Giulia Provola', 'Jean-Paul Exemplaire', 'Paulette Fictive'],
    societe: 'Société Bidon SARL',
  });
  let total = 0;
  for (const fil of fils) {
    for (const m of fil.messages) {
      const brut = (m.texte ?? [m.html ?? '']).join('\n');
      if (!brut) continue;
      total++;
      const sortie = anonymize(brut, noms);
      // texte brut des fixtures (en-têtes de formulaire et signatures compris) : détecteurs d'identifiants seulement,
      // les détecteurs « libres » sont rejoués sur le texte nettoyé par eval/extract.test.ts.
      assert.equal(somme(scan(sortie, noms, false)), 0, sortie);
    }
  }
  assert.ok(total >= 8);
  const sensibles = [
    'martine', 'testeur', 'provola', 'exemplaire', 'paulette', 'bidon', 'exemple.invalid', '06 12 34 56', '333 123',
    '98 76 54', '0145678901', 'lilas', 'peupliers', 'via roma', '75011', '69003', '00100', '15356', '15377', '15400',
    '6a12345678901', 'mr12345678', 'fr76', 'perso',
  ];
  const tout = fils
    .flatMap((f) => f.messages.map((m) => anonymize((m.texte ?? [m.html ?? '']).join('\n'), noms)))
    .join('\n')
    .normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  for (const s of sensibles) assert.ok(!tout.includes(s), `survivant : ${s}`);
});

// ---------- barrière indépendante de la liste de noms (sondes de la revue, données fictives) ----------

test('la barrière bloque sans liste de noms : paires de mots capitalisés, lignes nominales, lignes finales', () => {
  const cas = [
    'Je suis Martine Testeur et mon colis manque.',
    'Mon colis manque.\nMartine',
    'Mon colis manque. Merci.\nInstitut Belle Ombre',
    'Où est mon colis ? Je l\'attends.\nM. Testeur',
    'Merci pour tout.\nmartine testeur',
  ];
  for (const t of cas) assert.ok(somme(scan(t, [])) > 0, t);
});

test('la barrière bloque les e-mails masqués, les adresses étrangères et les codes postaux à 4 chiffres', () => {
  const cas = [
    'écrire à martine.testeur (at) gmail.com', 'écrire à martine [at] gmail.com', 'écrire à martine.t @ gmail.com',
    'J\'habite Rue de la Loi 16, 1000 Bruxelles.', 'J\'habite 12 cours Mirabeau.', 'J\'habite C/ Mayor, 12.',
    'J\'habite Avda. de la Constitución 5.', 'J\'habite P.zza Garibaldi 3.', 'rue de la paix n° 12',
    'lieu-dit La Combe', 'rue du Moulin 1650', 'appelez le 06/12/34/56/78', 'appelez le 612.34.56.78',
    'appelez le 06\u00a012\u202f34 56 78',
  ];
  for (const t of cas) assert.ok(somme(scan(t, [])) > 0, t);
});

test('la barrière ne signale pas un message ordinaire anonymisé', () => {
  const ok = [
    'Bonjour,\nMon colis [COMMANDE] n\'est pas arrivé depuis le 2026-10-12 14:30. Pouvez-vous vérifier ?\nMerci.',
    'Bonjour [NOM],\nVotre colis est chez Colis Privé. Il arrive demain.',
    'Où est mon colis ?',
  ];
  for (const t of ok) assert.equal(somme(scan(t, [])), 0, t);
});

// ---------- détails exposés au diagnostic : mêmes décomptes que scan ----------

test('correspondances et détails donnent exactement les compteurs de scan', () => {
  const textes = [
    BRUT,
    'Mon colis manque.\nMerci\nMartine Testeur',
    'Je suis Martine Testeur de Paris.\nGWENDOLINE\nMarie\nDupont',
    'Où est mon colis ?\n- Marie\n2 colis\nInstitut Belle Ombre',
  ];
  for (const t of textes) {
    const c = scan(t, []);
    const trouvees = correspondances(t);
    for (const k of DETECTES) assert.equal(trouvees[k].length, c[k], `${k} : ${t}`);
    assert.equal(detailsNomsProbables(t).length, c.nom_probable, t);
    assert.equal(detailsFinDeMessage(t).length, c.fin_de_message, t);
  }
  const d = detailsNomsProbables('Je suis Martine Testeur.\nMarie');
  assert.deepEqual(d.map((x) => [x.type, x.indiceMot, x.nbMots]), [['paire', 2, 4], ['ligne', 0, 1]]);
  assert.equal(d[1].rangDepuisLaFin, 0);
});

test('liste de mots ordinaires partagée avec le filet', () => {
  assert.ok(MOTS_ORDINAIRES.has('bonjour') && MOTS_ORDINAIRES.has('colissimo'));
  assert.ok(estOrdinaire('Bonjour.') && estOrdinaire('Privé') && !estOrdinaire('Testeur'));
  assert.equal(somme(scan('Colis Privé a livré.\nMondial Relay aussi.', [])), 0);
});
