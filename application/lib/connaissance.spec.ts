// « Base de connaissance » (lot K5) : lectures des paramètres et des formulaires (lib/connaissance.ts), compteur du menu, mots de l'équipe.
// Sans base ni session. Les gestes et les droits sont prouvés par appel dans lib/droits-connaissance.spec.ts.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { adresseListe, codeRetour, extrait, filtreDeParametres, motsDeRecherche, parQui, saisieDeFormulaire, sourcesDeSaisie } from './connaissance.ts';
import { compteurConnaissance } from './etat-service.ts';
import { sourcesLisibles } from './sources-page.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';
import { CONNAISSANCE, ETAT_INFORMATION, ETAT_QUESTION, MOTIF_CHANGEMENT, ORIGINE_INFORMATION, RETOUR_CONNAISSANCE } from './vocabulaire-connaissance.ts';
import { MOTIFS_VERSION } from '../../core/connaissance-controle.ts';

const MAINTENANT = new Date('2026-11-19T10:00:00Z');

describe('connaissance : paramètres d\'adresse', () => {
  it('listes fermées : une valeur inconnue est ignorée ; recherche bornée ; page 1 omise dans l\'adresse', () => {
    const f = filtreDeParametres({ q: '  colle  ', etat: 'verifiee', origine: 'pirate', produit: '12abc', page: '3' });
    assert.deepEqual(f, { recherche: 'colle', produitId: null, etat: 'verifiee', origine: null, page: 3, parPage: 20 });
    assert.equal(filtreDeParametres({ q: 'x'.repeat(500) }).recherche.length, 80);
    assert.equal(filtreDeParametres({ etat: "proposee' or 1=1" }).etat, null);
    assert.equal(adresseListe({ ...f, page: 1 }), '/connaissance?q=colle&etat=verifiee');
    assert.equal(adresseListe(filtreDeParametres({})), '/connaissance');
  });
  it('lignes par page : 20, 50 ou 100, gardées dans l\'adresse (20 par défaut, omis) ; toute autre valeur revient à 20', () => {
    assert.equal(filtreDeParametres({ par: '50' }).parPage, 50);
    assert.equal(filtreDeParametres({ par: '100000' }).parPage, 20);
    assert.equal(filtreDeParametres({ par: 'x' }).parPage, 20);
    assert.equal(adresseListe(filtreDeParametres({ par: '100', page: '2' })), '/connaissance?par=100&page=2');
    assert.equal(adresseListe(filtreDeParametres({ par: '20' })), '/connaissance');
  });
  it('mots de recherche pliés, sans accents ni signes, deux lettres au moins', () => {
    assert.deepEqual(motsDeRecherche('Colle « Rapide » à cils ; x'), ['colle', 'rapide', 'cils']);
  });
  it('code de retour : liste fermée seulement', () => {
    assert.equal(codeRetour('creee'), 'creee');
    assert.equal(codeRetour('<script>'), null);
    assert.equal(codeRetour(['creee']), null);
  });
});

describe('connaissance : formulaire', () => {
  it('sources : https seulement, cinq au plus, sans doublon, titre = domaine', () => {
    assert.deepEqual(sourcesDeSaisie('https://www.fabricant.example/a\n\nhttps://www.fabricant.example/a', MAINTENANT), [
      { type: 'web', url: 'https://www.fabricant.example/a', titre: 'fabricant.example', lu_le: MAINTENANT.toISOString() },
    ]);
    assert.equal(sourcesDeSaisie('http://fabricant.example/a', MAINTENANT), null);
    assert.equal(sourcesDeSaisie('javascript:alert(1)', MAINTENANT), null);
    assert.equal(sourcesDeSaisie(Array.from({ length: 6 }, (_, i) => `https://f.example/${i}`).join('\n'), MAINTENANT), null);
  });
  it('contrôle de la page (sans recharger) et contrôle du serveur disent la même chose', () => {
    const cas = ['', 'https://f.example/a', 'https://f.example/a\n\nhttps://g.example/b', 'http://f.example/a', 'javascript:alert(1)', 'https://localhost/a',
      'https://u:p@f.example/a', 'f.example/a', Array.from({ length: 6 }, (_, i) => `https://f.example/${i}`).join('\n'), `https://f.example/${'a'.repeat(2001)}`];
    for (const t of cas) assert.equal(sourcesLisibles(t), sourcesDeSaisie(t, MAINTENANT) !== null, JSON.stringify(t.slice(0, 40)));
  });
  it('produit pris dans la liste connue seulement ; sujet par défaut le titre du produit ; source gardée conserve son titre', () => {
    const f = new FormData();
    f.set('question', 'Q ?'); f.set('reponse', 'R.'); f.set('produit', '7'); f.set('sources', 'https://f.example/a');
    const gardee = { type: 'web' as const, url: 'https://f.example/a', titre: 'Page du fabricant', lu_le: '2026-11-01T00:00:00.000Z' };
    const s = saisieDeFormulaire(f, [{ produitId: 7, titre: 'Kit rehaussement' }], MAINTENANT, [gardee, { type: 'shopify', url: null, titre: 'Fiche', lu_le: '2026-11-01T00:00:00.000Z' }]);
    assert.ok(s.ok);
    assert.deepEqual([s.valeurs.sujet, s.valeurs.produit, s.valeurs.sources.map((x) => x.titre)], ['Kit rehaussement', { id: 7, titre: 'Kit rehaussement' }, ['Fiche', 'Page du fabricant']]);
    f.set('produit', '8');
    const t = saisieDeFormulaire(f, [{ produitId: 7, titre: 'Kit rehaussement' }], MAINTENANT);
    assert.ok(t.ok);
    assert.equal(t.valeurs.produit, null);
    f.set('reponse', '   ');
    assert.deepEqual(saisieDeFormulaire(f, [], MAINTENANT), { ok: false, code: 'champs' });
  });
});

describe('connaissance : affichage', () => {
  it('qui : le service, vous, l\'équipe ; jamais une adresse', () => {
    assert.equal(parQui('service', 'myriam@exemple.test'), 'le service');
    assert.equal(parQui('Myriam@exemple.test', 'myriam@exemple.test'), 'vous');
    assert.equal(parQui('cindy@exemple.test', 'myriam@exemple.test'), 'l’équipe');
    assert.equal(parQui('cindy@exemple.test', ''), 'l’équipe');
  });
  it('extrait de 120 signes au plus, espaces réduites', () => {
    assert.equal(extrait('a  b\nc'), 'a b c');
    const e = extrait('mot '.repeat(60));
    assert.ok([...e].length <= 120 && e.endsWith('…'));
  });
  it('compteur du menu : absent à zéro, nombre, « ? » si la lecture échoue', () => {
    assert.equal(compteurConnaissance(0), null);
    assert.deepEqual(compteurConnaissance(3), { texte: '3', libelle: '3 informations à vérifier', famille: 'etat-attention' });
    assert.equal(compteurConnaissance(null)?.texte, '?');
  });
  it('chaque motif de changement a ses mots ; aucun mot interdit dans le vocabulaire', () => {
    for (const m of MOTIFS_VERSION) assert.ok(MOTIF_CHANGEMENT[m], m);
    const textes: string[] = [];
    const parcourir = (v: unknown): void => {
      if (typeof v === 'string') textes.push(v);
      else if (typeof v === 'function') textes.push(String((v as (...x: unknown[]) => unknown)(2, 'hier', 'vous')));
      else if (v && typeof v === 'object') for (const x of Object.values(v)) parcourir(x);
    };
    parcourir([CONNAISSANCE, ETAT_INFORMATION, ORIGINE_INFORMATION, ETAT_QUESTION, MOTIF_CHANGEMENT, RETOUR_CONNAISSANCE]);
    const trouves = textes.flatMap((t) => trouverMotsInterdits(t).map((m) => `${JSON.stringify(m)} : ${t}`));
    assert.deepEqual(trouves, []);
    // « Base de connaissance » : le nom de l'écran choisi par Simon (2026-12-15) ; « base » seul reste interdit.
    assert.ok(textes.every((t) => !/\b(base|entrée|IA|LLM)\b/i.test(t.replace(/base de connaissance/gi, ''))), 'ni « base », ni « entrée », ni « IA »');
  });
});
