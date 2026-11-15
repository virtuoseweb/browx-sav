// Références des liens et notifications (node --test) : formes réelles (fixtures inventées), liens encodés derrière une redirection de suivi,
// motifs ancrés (pas de faux positif), bornes, et aucun lien avec le routeur.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';
import { REFERENCES_MAX, TEXTE_MAX, referencesDuDossier, referencesDuMessage } from './references-liens.ts';

const FACTURE = 'https://track.pstmrk.it/3s/08c87b-80.myshopify.com%2Fapps%2Fdownload%3Fhash%3Dabc_def%26template_type%3Dinvoice%26lang%3Dspanish%26ids%3D8793199411536%26sig%3Dff00/Yvrc/9DnJAQ/AQ/x/1/y';
const CITATION = `Quisiera saber dónde se encuentra mi pedido\n\nEl El vie, 6 nov 2026 a las 22:07, Brow.X Professionnel <sender@example.test>\nescribió:\n\n> Hola Ana,\n> Descargar mi factura\n> <${FACTURE}>\n`;

describe('referencesDuMessage', () => {
  it('lit le n° de commande du lien de suivi Futurlog', () => {
    assert.deepEqual(referencesDuMessage('Suivi : https://tracking.futurlog.com/Brow.X-Professionnel/16724/30012/80649885 merci'),
      [{ source: 'lien_futurlog', type: 'numero_commande', valeur: '16724' }]);
  });
  it('lit l’identifiant Shopify du lien de facture encodé, derrière la redirection, même cité', () => {
    assert.deepEqual(referencesDuMessage(CITATION), [{ source: 'lien_facture', type: 'id_shopify', valeur: '8793199411536' }]);
  });
  it('lit aussi un lien de facture non encodé', () => {
    const r = referencesDuMessage('https://boutique.example.test/apps/download?hash=a&template_type=invoice&ids=8793199411536&sig=b');
    assert.deepEqual(r.map((x) => x.valeur), ['8793199411536']);
  });
  it('lit les notifications citées en trois langues', () => {
    const r = referencesDuMessage('> Commande #16724 confirmée\nPedido #16725\nOrder #16726 shipped');
    assert.deepEqual(r.map((x) => [x.source, x.valeur]), [['notification_citee', '16724'], ['notification_citee', '16725'], ['notification_citee', '16726']]);
  });
  it('ne lit pas les faux positifs', () => {
    for (const t of [
      'Code postal 75001 Paris', 'Mon téléphone : 06 12 34 56 78', 'Total 12345,67 €', 'Commande 16724 sans dièse', 'commandes #1234', 'Total order #12345.67 EUR', 'Order #12345,50 €',
      'https://example.test/apps/download?template_type=packing&ids=8793199411536', 'https://example.test/page?ids=8793199411536',
      'https://tracking.futurlog.com.evil.test/x/16724/1/2', 'https://evil-tracking.futurlog.com/x/16724/1/2', 'https://tracking.futurlog.com/x/1672/1/2',
      'https://example.test/commande-16724/1/2', 'https://example.test/?q=Commande #16724',
    ]) assert.deepEqual(referencesDuMessage(t), [], t);
  });
  it('borne le nombre de références et la taille du texte', () => {
    const beaucoup = Array.from({ length: 50 }, (_, i) => `Commande #${20000 + i}`).join('\n');
    assert.equal(referencesDuMessage(beaucoup).length, REFERENCES_MAX);
    assert.deepEqual(referencesDuMessage(`${'x'.repeat(TEXTE_MAX)} Commande #16724`), []);
  });
  it('un « % » isolé ne casse pas le décodage', () => {
    assert.equal(referencesDuMessage('https://tracking.futurlog.com/B%/16724/1/2').length, 1);
  });
});

describe('referencesDuDossier', () => {
  it('rassemble les messages de la cliente et de l’équipe, sans doublon', () => {
    const r = referencesDuDossier([
      { texte: CITATION }, { texte: 'Voici : https://tracking.futurlog.com/Brow.X-Professionnel/16724/30012/80649885' },
      { texte: 'https://tracking.futurlog.com/Brow.X-Professionnel/16724/30012/80649885' },
    ]);
    assert.deepEqual(r.map((x) => `${x.source}:${x.valeur}`), ['lien_facture:8793199411536', 'lien_futurlog:16724']);
  });
});

describe('séparation du routeur', () => {
  it('le module n’importe rien (jamais core/route*) : une référence ne décide jamais d’un envoi', () => {
    const src = readFileSync(new URL('./references-liens.ts', import.meta.url), 'utf8');
    assert.doesNotMatch(src, /^\s*(import|export)\b[^\n]*\bfrom\b/m);
    assert.doesNotMatch(src, /\bimport\s*\(/);
    assert.doesNotMatch(src, /^(import|export)\b[^\n]*route/m);
  });
  // L'autre sens, le seul qui empêche une référence de décider d'un envoi : ni le routeur (core/route.ts, core/route/), ni les jobs (jobs/) ne
  // lisent ce module. Le texte du fichier est cherché tel quel : import, import dynamique ou réexport, tous nomment le module.
  it('ni le routeur ni les jobs ne l’importent', () => {
    const racine = new URL('../', import.meta.url);
    const fichiers = ['core/route.ts'];
    for (const dossier of ['core/route/', 'jobs/']) for (const nom of readdirSync(new URL(dossier, racine))) if (nom.endsWith('.ts')) fichiers.push(dossier + nom);
    assert.ok(fichiers.length > 10, 'le balayage doit lire le routeur et les jobs');
    const fautifs = fichiers.filter((f) => /references-liens/.test(readFileSync(new URL(f, racine), 'utf8')));
    assert.deepEqual(fautifs, []);
  });
});
