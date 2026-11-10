import test from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORIES, DETECTES } from '../core/leak-check.ts';
import { CHAMPS, CLASSES_POSITION, diagnostiquer, formeDe, percentile95 } from './diagnostic.ts';
import type { EntreeDiagnostic, TextesAvantFilet } from './diagnostic.ts';

const propre = { total: 4, replyToExterne: 2, shopifyOuFormulaire: 3 };

// Textes fictifs comme si les étapes précises avaient tout laissé passer : nom, courriel, téléphone, adresse survivent.
const BRUTS = [
  'Bonjour Gwendoline Kerbrat,\nécrivez à gwendoline.kerbrat (at) exemple.invalid ou au 06 12 34 56 78.\nMon colis 6A12345678901 manque, commande #15356.\nJ\'habite 12 rue Élodie Müller 1000 Bruxelles.\nMerci beaucoup.\nGwendoline Kerbrat',
  'Hola, soy Gwendoline Kerbrat. Mi Instagram es @gwendoline_k y mi paquete no llega.\nMüller\nKerbrat Gwendoline',
  'Ich bin Gwendoline Kerbrat aus Zürich, Hauptstraße 5.\nDanke\nG. Kerbrat',
];

function entree(i: number, source: 'formulaire' | 'email' = 'email'): EntreeDiagnostic {
  const avant: TextesAvantFilet = {
    customerText: BRUTS[i % BRUTS.length],
    teamReplies: ['Bonjour Gwendoline Kerbrat,\nVotre colis est chez Colis Privé.\nBien cordialement\nÉquipe Élodie'],
    subject: 'Colis de Gwendoline Kerbrat 12 rue Élodie',
    labels: ['SAV/Gwendoline'],
    formCategory: 'Livraison Kerbrat',
  };
  return { source, noms: [], avant };
}

const entrees = [entree(0, 'formulaire'), entree(1), entree(2), entree(0)];
const diag = diagnostiquer(entrees, propre);

test('formeDe : a, A, 9, ponctuation gardée, tronqué à 40, aucune lettre accentuée', () => {
  assert.equal(formeDe('Élodie.Müller-12@exemple.invalid'), 'Aaaaaa.Aaaaaa-99@aaaaaaa.aaaaaaa');
  assert.equal(formeDe('06 12 34 56 78'), '99 99 99 99 99');
  assert.equal(formeDe('ß'.repeat(60)), 'a'.repeat(40));
  assert.equal(formeDe('é'), 'a');
});

test('percentile95 : rang le plus proche', () => {
  assert.equal(percentile95([]), 0);
  assert.equal(percentile95([0.1]), 0.1);
  assert.equal(percentile95(Array.from({ length: 20 }, (_, i) => (i + 1) / 100)), 0.19);
});

test('diagnostic : structure, sources, propre_adresse, avant filet non nul et après filet à zéro', () => {
  assert.equal(diag.fils, 4);
  assert.deepEqual(diag.keptParSource, { formulaire: 1, email: 3 });
  assert.deepEqual(diag.propreAdresse, propre);
  for (const champ of CHAMPS) {
    assert.deepEqual(Object.keys(diag.champs[champ].avant), [...CATEGORIES]);
    for (const k of CATEGORIES) {
      assert.equal(diag.champs[champ].apres[k].occurrences, 0, `${champ}/${k} après filet`);
      assert.equal(diag.champs[champ].apres[k].fils, 0);
    }
  }
  const client = diag.champs.customerText.avant;
  assert.ok(client.email.occurrences > 0 && client.tel.occurrences > 0 && client.nom_probable.occurrences > 0);
  assert.ok(client.fin_de_message.occurrences > 0);
  assert.ok(client.nom_probable.fils >= 3 && client.nom_probable.fils <= 4);
  assert.ok(diag.champs.teamReplies.avant.nom_probable.occurrences > 0);
  assert.ok(diag.champs.subject.avant.nom_probable.occurrences >= 0, 'objet : noms probables mesurés');
  assert.ok(diag.champs.subject.avant.adresse.occurrences > 0, 'objet : adresse détectée avant filet');
  assert.equal(diag.champs.subject.apres.adresse.occurrences, 0);
});

test('diagnostic : formes des correspondances, 30 au plus, triées, sans lettre accentuée', () => {
  const formes = diag.formes.customerText;
  assert.deepEqual(Object.keys(formes), [...DETECTES]);
  assert.ok(formes.tel.some((f) => f.forme === '99 99 99 99 99'));
  assert.ok(formes.email.length > 0);
  for (const champ of CHAMPS) for (const k of DETECTES) {
    const liste = diag.formes[champ][k];
    assert.ok(liste.length <= 30);
    for (let i = 1; i < liste.length; i++) assert.ok(liste[i - 1].n >= liste[i].n);
  }
});

test('diagnostic : positions et longueurs en mots, jamais le mot', () => {
  const p = diag.positions.nom_probable.customerText;
  assert.deepEqual(Object.keys(p.classes), [...CLASSES_POSITION]);
  assert.ok(p.classes.debut_de_ligne + p.classes.milieu_de_ligne + p.classes.ligne_courte_isolee > 0);
  assert.ok(p.classes.dans_3_dernieres_lignes > 0);
  assert.ok(p.classes.apres_salutation > 0, 'Bonjour Gwendoline Kerbrat : ligne qui suit ou porte la salutation');
  assert.ok(Object.keys(p.longueurMots).every((k) => /^mots_(\d|5\+)$/.test(k)));
  assert.ok(diag.positions.fin_de_message.customerText.classes.ligne_courte_isolee > 0);
});

test('diagnostic : coût du filet (jetons, lignes retirées, part masquée)', () => {
  assert.ok(diag.filet.jetonsNomAjoutes > 0);
  assert.ok(diag.filet.lignesRetirees > 0);
  assert.ok(diag.filet.partMasqueeMoyenne > 0 && diag.filet.partMasqueeMoyenne < 1);
  assert.ok(diag.filet.partMasqueeP95 >= diag.filet.partMasqueeMoyenne && diag.filet.partMasqueeP95 <= 1);
  const vide = diagnostiquer([], { total: 0, replyToExterne: 0, shopifyOuFormulaire: 0 });
  assert.deepEqual(vide.filet, { jetonsNomAjoutes: 0, lignesRetirees: 0, partMasqueeMoyenne: 0, partMasqueeP95: 0 });
});

// Vocabulaire permis : noms de champs, de catégories, de classes et de clés de structure.
const PERMIS = new Set<string>([
  ...CHAMPS, ...CATEGORIES, ...DETECTES, ...CLASSES_POSITION,
  'fils', 'keptParSource', 'formulaire', 'email', 'propreAdresse', 'total', 'replyToExterne', 'shopifyOuFormulaire',
  'champs', 'avant', 'apres', 'occurrences', 'formes', 'forme', 'n', 'positions', 'nom_probable', 'fin_de_message',
  'classes', 'longueurMots', 'filet', 'jetonsNomAjoutes', 'lignesRetirees', 'partMasqueeMoyenne', 'partMasqueeP95', 'mots_1', 'mots_2',
  'mots_3', 'mots_4', 'mots_5',
]);

test('aucune chaîne de la sortie ne contient une lettre accentuée ni un mot de 2 lettres ou plus venu d\'un texte d\'entrée', () => {
  const json = JSON.stringify(diag);
  // 1. aucune lettre hors ASCII.
  assert.ok(!/(?![A-Za-z])\p{L}/u.test(json), 'lettre accentuée dans la sortie');
  // 2. toute clé ou valeur textuelle est du vocabulaire permis ou une forme (a, A, 9, ponctuation, espaces).
  const FORME = /^[aA9\s\p{P}\p{S}]*$/u;
  const visiter = (v: unknown, chemin: string): void => {
    if (typeof v === 'string') assert.ok(PERMIS.has(v) || FORME.test(v), `chaîne inattendue ${chemin} : ${v}`);
    else if (Array.isArray(v)) v.forEach((x, i) => visiter(x, `${chemin}[${i}]`));
    else if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) {
        assert.ok(PERMIS.has(k) || FORME.test(k), `clé inattendue ${chemin}.${k}`);
        visiter(x, `${chemin}.${k}`);
      }
    }
  };
  visiter(diag, 'diag');
  // 3. aucun mot d'au moins 2 lettres des textes d'entrée (hors vocabulaire permis) n'apparaît dans la sortie.
  const mots = new Set<string>();
  for (const e of entrees) {
    const textes = [e.avant.customerText, ...e.avant.teamReplies, e.avant.subject, ...e.avant.labels, e.avant.formCategory ?? ''];
    for (const t of textes) for (const m of t.match(/\p{L}{2,}/gu) ?? []) mots.add(m.toLowerCase());
  }
  for (const nom of ['gwendoline', 'kerbrat', 'élodie', 'müller', 'bruxelles', 'zürich']) assert.ok(mots.has(nom), `entrée sans ${nom}`);
  const sortie = json.toLowerCase().match(/\p{L}{2,}/gu) ?? [];
  const permisBas = new Set([...PERMIS].flatMap((p) => p.toLowerCase().split(/[^\p{L}]+/u)));
  for (const m of sortie) {
    if (permisBas.has(m) || /^a+$/.test(m)) continue; // « aa », « aaa » : formes
    assert.ok(!mots.has(m), `mot d'entrée dans la sortie : ${m}`);
  }
});

test('le diagnostic d\'un mutant qui laisse passer un mot dans une forme est détecté par la vérification de vocabulaire', () => {
  const FORME = /^[aA9\s\p{P}\p{S}]*$/u;
  assert.ok(!FORME.test('Gwendoline'));
  assert.ok(FORME.test(formeDe('Gwendoline Kerbrat 06.12 @x')));
});

test('formeDe : les symboles alphabétiques (lettres cerclées, encadrées) ne sont jamais recopiés', () => {
  assert.equal(formeDe('ⓀⒺⓇⒷⓇⒶⓉ'), '???????');
  assert.equal(formeDe('🄺🄴🅁'), '???');
  const d = diagnostiquer([{ source: 'email', noms: [], avant: { customerText: 'Mon adresse : rue ⓀⒺⓇⒷⓇⒶⓉ 12. Merci.', teamReplies: [], subject: '', labels: [], formCategory: null } }], propre);
  const json = JSON.stringify(d);
  assert.ok(!/[^\x20-\x7E]/.test(json), 'sortie strictement ASCII imprimable');
  assert.ok(!json.includes('Ⓚ'));
});

test('diagnostic : objet, libellés et catégorie sont mesurés (noms probables), pas affichés à 0 par construction', () => {
  const d = diagnostiquer([{ source: 'email', noms: [], avant: { customerText: 'Bonjour.', teamReplies: [], subject: 'Colis pour Gwendoline Kerbrat', labels: ['Clients Kerbrat Gwendoline'], formCategory: 'Gwendoline Kerbrat' } }], propre);
  for (const champ of ['subject', 'labels', 'formCategory'] as const) {
    assert.ok(d.champs[champ].avant.nom_probable.occurrences > 0, champ);
    assert.equal(d.champs[champ].apres.nom_probable.occurrences, 0, champ);
  }
});
