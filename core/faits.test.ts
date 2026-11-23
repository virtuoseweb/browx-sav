import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { controlerFaitsIA, extraireFaits, normaliserTelephone, numeroBoucheTrou, valeursDe } from './faits.ts';
import type { Fait, FaitIA } from './faits.ts';
import { parserFormulaire } from '../eval/extract.ts';

const libre = (texte: string, nomEnTete: string | null = null) => ({ texte, formulaire: null, nomEnTete });
const sans = (faits: Fait[]) => faits.map(({ type, valeur, source, message }) => `${type}:${valeur}:${source}:${message}`);

describe('numeroBoucheTrou (champ n° du formulaire)', () => {
  it('0, 0000, 00000, 11111, 1234, 12345, 123456, « #0000 » : bouche-trou', () => {
    for (const v of ['0', '0000', '00000', '#00000', '11111', '1234', '12345', '123456', ' 0000 ']) assert.equal(numeroBoucheTrou(v), true, v);
  });
  it('un vrai n°, un texte, vide : non', () => {
    for (const v of ['15400', '#15400', '12346', '23456', 'pas de commande', '', null, '12']) assert.equal(numeroBoucheTrou(v), false, String(v));
  });
});

describe('extraireFaits : formulaire', () => {
  const corps = (commande: string) => [
    'Indicatif de pays:', '+33', 'Nom:', 'Ada Fictive', 'E-mail:', 'ada@exemple.invalid', 'Telephone:', '06 00 00 00 01',
    'Numéro De Commande #:', commande, 'Quel Est Le Sujet De Votre Demande ?:', 'Livraison / Suivi de colis', 'Message:', 'Où est mon colis ?',
  ].join('\n');
  it('rend e-mail, téléphone (avec indicatif), pays, nom et n° du champ, source formulaire', () => {
    const f = parserFormulaire(corps('#15400'))!;
    assert.equal(f.email, 'ada@exemple.invalid');
    assert.equal(f.telephone, '06 00 00 00 01');
    assert.equal(f.pays, '+33');
    const faits = extraireFaits([{ texte: f.message, formulaire: f, nomEnTete: null }]);
    assert.deepEqual(sans(faits), [
      'numero_commande:15400:formulaire:0', 'email:ada@exemple.invalid:formulaire:0', 'telephone:+33600000001:formulaire:0',
      'nom:Ada Fictive:formulaire:0', 'pays:+33:formulaire:0',
    ]);
  });
  it('n° bouche-trou : aucun fait n° de commande', () => {
    for (const n of ['0000', '00000', '12345']) {
      const f = parserFormulaire(corps(n))!;
      assert.deepEqual(valeursDe(extraireFaits([{ texte: f.message, formulaire: f, nomEnTete: null }]), 'numero_commande'), [], n);
    }
  });
});

describe('extraireFaits : e-mail libre, tout le fil', () => {
  it('fait de la signature retenu avec la source signature ; fait du second message retenu', () => {
    const faits = extraireFaits([
      libre('Bonjour, mon colis n\'est pas arrivé.\n\nCordialement,\nAda Fictive\n06 00 00 00 02'),
      libre('Je vous écris aussi depuis ada.autre@exemple.invalid, commande 15401.'),
    ]);
    assert.deepEqual(sans(faits.filter((f) => f.type !== 'numero_suivi')), [
      'telephone:0600000002:signature:0', 'numero_commande:15401:texte:1', 'email:ada.autre@exemple.invalid:texte:1',
    ]);
  });
  it('anglais et espagnol : n° et code postal lus', () => {
    const en = extraireFaits([libre('Hello, my order 15402 has not arrived, postcode 75011 Paris.')]);
    assert.deepEqual(valeursDe(en, 'numero_commande'), ['15402']);
    const es = extraireFaits([libre('Hola, mi pedido 15403 no ha llegado.')]);
    assert.deepEqual(valeursDe(es, 'numero_commande'), ['15403']);
  });
  it('deux demandes dans un message : les deux n° sont des faits (le routeur, lui, sort en deux_numeros)', () => {
    assert.deepEqual(valeursDe(extraireFaits([libre('Commande 15404 pas reçue, et je veux annuler la commande 15405.')]), 'numero_commande'), ['15404', '15405']);
  });
  it('nom de l\'en-tête, source en_tete ; même fait deux fois : gardé une fois', () => {
    const faits = extraireFaits([libre('commande 15400', 'Ada Fictive'), libre('commande 15400')]);
    assert.deepEqual(sans(faits), ['nom:Ada Fictive:en_tete:0', 'numero_commande:15400:texte:0']);
  });
  it('n° de suivi : candidat, jamais un téléphone', () => {
    const faits = extraireFaits([libre('Mon suivi est XY12345678FR, tel 0600000003')]);
    assert.deepEqual(valeursDe(faits, 'numero_suivi'), ['XY12345678FR']);
  });
});

describe('controlerFaitsIA (faux classifieur : sortie injectée)', () => {
  const textes = ['Bonjour, ma commande 15400 n\'est pas arrivée.\nAda Fictive\n06 00 00 00 04', 'Hi, my parcel tracking is XY99999999FR'];
  const code = extraireFaits(textes.map((t) => libre(t)));
  it('fait inventé rejeté (extrait absent du fil, ou valeur absente de l\'extrait)', () => {
    const ia: FaitIA[] = [
      { type: 'email', valeur: 'ada@exemple.invalid', extrait: 'écrivez-moi à ada@exemple.invalid' },
      { type: 'numero_commande', valeur: '15999', extrait: 'ma commande 15400' },
      { type: 'code_postal', valeur: '75011', extrait: '' },
    ];
    const r = controlerFaitsIA(ia, textes, code);
    assert.equal(r.rejetes, 3);
    assert.deepEqual(r.retenus, []);
  });
  it('fait recopié retenu (signature, second message, autre langue, blancs et casse repliés), source ia', () => {
    const ia: FaitIA[] = [
      { type: 'telephone', valeur: '06 00 00 00 04', extrait: 'Ada Fictive 06 00 00 00 04' },
      { type: 'numero_suivi', valeur: 'XY99999999FR', extrait: 'MY PARCEL TRACKING IS XY99999999FR' },
      { type: 'numero_commande', valeur: '#15400', extrait: 'ma commande 15400' },
    ];
    const r = controlerFaitsIA(ia, textes, code);
    assert.equal(r.rejetes, 0);
    assert.deepEqual(sans(r.retenus), ['telephone:0600000004:ia:0', 'numero_suivi:XY99999999FR:ia:1', 'numero_commande:15400:ia:0']);
  });
  it('écart avec la lecture déterministe compté (second avis)', () => {
    // L'IA ne rend ni le n° 15400 ni le téléphone que le code lit dans le texte : deux écarts ; le n° rendu, un seul ; un fait de plus que le code, un écart.
    assert.equal(controlerFaitsIA([], textes, code).ecarts, 2);
    assert.equal(controlerFaitsIA([{ type: 'numero_commande', valeur: '15400', extrait: 'commande 15400' }], textes, code).ecarts, 1);
    assert.equal(controlerFaitsIA([
      { type: 'numero_commande', valeur: '15400', extrait: 'commande 15400' }, { type: 'telephone', valeur: '0600000004', extrait: '06 00 00 00 04' },
      { type: 'code_postal', valeur: '15400', extrait: 'commande 15400' },
    ], textes, code).ecarts, 1);
    assert.equal(controlerFaitsIA(undefined, textes, code).rejetes, 0);
  });
});

describe('normaliserTelephone', () => {
  it('indicatif écrit, indicatif du formulaire, chiffres seuls, trop court', () => {
    assert.equal(normaliserTelephone('+33 6 00 00 00 05'), '+33600000005');
    assert.equal(normaliserTelephone('0033 6 00 00 00 05'), '+33600000005');
    assert.equal(normaliserTelephone('06 00 00 00 05', 'France (+33)'), '+33600000005');
    assert.equal(normaliserTelephone('06 00 00 00 05'), '0600000005');
    assert.equal(normaliserTelephone('1234'), null);
  });
});
