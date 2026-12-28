// Garde des mots de l'équipe (docs/ux-equipe.md §4) : la recherche doit trouver les mots de la machine et laisser passer le français ordinaire.
// Mutant attendu : une frontière de mot retirée (« fil » dans « Profil ») ou une règle de code sous `i` (« Bonjour » en capitales) fait échouer ce fichier.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { COQUILLE, DETAILS_TECHNIQUES, EN_ATTENTE, ROUTE_TEXTE_BROW_X, ROUTES, chercher, cibleSuivie, controleTexteBrowX, extraire, juger } from '../../scripts/verifier-mots-equipe.ts';
import type { Mesure } from '../../scripts/verifier-mots-equipe.ts';
import { MOTS_INTERDITS, REGLES_MOTS_INTERDITS, estSurPourEquipe, texteSurPourEquipe, trouverMotsInterdits } from './mots-equipe.ts';

const mots = (t: string) => trouverMotsInterdits(t).map((m) => m.mot);

describe('mots interdits pour l\'équipe : ce qui passe', () => {
  const propres = [
    'Profil', 'profils', 'Profil d\'achat', 'défilé', 'décadence', 'nombre', 'pénombre', 'influx', 'exceptionnel', 'exceptionnelle', 'filtre',
    'Brouillon', 'brouillon prêt', 'Bonjour Camille', 'Futurlog vérifié il y a 2 h', 'Colis Privé', 'Shopify ne répond pas.', 'SAV', 'DPD',
    'Camille E., suivi de colis', 'Mes chiffres', 'Réglages', 'tournée de 11 h ou de 19 h 30', 'Rétractation', 'Point relais', 'n° de commande',
    'Il part dans quelques minutes', 'ticketing', 'montée', 'passager', 'Bonjour BROWX', 'T', 'F', 'Tx', 'T123', 'F12',
  ];
  for (const t of propres) {
    it(`« ${t} » passe`, () => assert.deepEqual(mots(t), []));
  }
  it('« Profil » passe, « Fil » et « FILS » non', () => {
    assert.deepEqual(mots('Profil'), []);
    assert.deepEqual(mots('Fil'), ['Fil']);
    assert.deepEqual(mots('FILS'), ['FILS']);
  });
});

describe('mots interdits pour l\'équipe : ce qui échoue', () => {
  const cas: Array<[string, string]> = [
    ['Dossier n° 12', 'Dossier'], ['les dossiers', 'dossiers'], ['Passage planifié', 'Passage'], ['au prochain passage', 'passage'],
    ['Flux 1', 'Flux'], ['le fil Gmail', 'fil'], ['des fils', 'fils'], ['Exception à traiter', 'Exception'], ['Disjoncteur ouvert', 'Disjoncteur'],
    ['mode ombre', 'ombre'], ['Empreinte', 'Empreinte'], ['HMAC', 'HMAC'], ['hmac', 'hmac'], ['la route', 'route'], ['Intention', 'Intention'],
    ['Exclusion', 'Exclusion'], ['acquitter', 'acquitter'], ['Alerte acquittée', 'acquittée'], ['acquittement', 'acquittement'],
    ['GitHub', 'GitHub'], ['le jeton', 'jeton'], ['Ticket Futurlog', 'Ticket'], ['Segment RFM', 'RFM'], ['Cadence', 'Cadence'], ['Moteur', 'Moteur'],
    ['Canvas', 'Canvas'], ['Campagnes', 'Campagnes'], ['Interrupteur d\'arrêt', 'Interrupteur'],
    ['Modèle T1', 'T1'], ['Modèle T12', 'T12'], ['F2', 'F2'], ['Ticket F1 n° 106700', 'F1'], ['voir § 4', '§'],
    ['colisee_en_attente', 'colisee_en_attente'], ['code colis_immobile_reclamation ici', 'colis_immobile_reclamation'],
    ['COLISPRIVE', 'COLISPRIVE'], ['GITHUB_JETON_DECLENCHEUR', 'GITHUB_JETON_DECLENCHEUR'],
  ];
  for (const [texte, attendu] of cas) {
    it(`« ${texte} » échoue sur « ${attendu} »`, () => assert.ok(mots(texte).includes(attendu), `${texte} → ${JSON.stringify(mots(texte))}`));
  }

  it('sans casse pour les mots, avec casse pour les codes', () => {
    assert.deepEqual(mots('DOSSIER'), ['DOSSIER']);
    assert.deepEqual(mots('Dossier'), ['Dossier']);
    assert.deepEqual(mots('t1'), []);
    assert.deepEqual(mots('Bonjour'), []);
    assert.deepEqual(mots('BONJOUR'), ['BONJOUR']);
  });

  it('un texte décomposé (NFD) est lu comme sa forme composée', () => {
    assert.deepEqual(mots('Exception'.normalize('NFD')), ['Exception']);
    assert.deepEqual(mots('défilé'.normalize('NFD')), []);
  });

  it('chaque occurrence est rapportée, dans l\'ordre, avec un extrait', () => {
    const t = trouverMotsInterdits('Le dossier est au fil, puis le passage.');
    assert.deepEqual(t.map((x) => x.mot), ['dossier', 'fil', 'passage']);
    assert.ok(t[0]!.extrait.includes('Le dossier est'));
  });

  it('chaque mot du §4 a une règle', () => {
    for (const id of [
      'passage', 'flux', 'fil', 'dossier', 'exception', 'disjoncteur', 'ombre', 'empreinte', 'hmac', 'route', 'intention', 'exclusion', 'acquitter',
      'github', 'jeton', 'ticket', 'rfm', 'cadence', 'moteur', 'canvas', 'campagne', 'interrupteur', 'snake_case', 'capitales_longues',
    ]) assert.ok(MOTS_INTERDITS.includes(id), id);
    assert.equal(new Set(MOTS_INTERDITS).size, REGLES_MOTS_INTERDITS.length);
  });
});

describe('traduction d\'un texte d\'action', () => {
  it('un texte propre passe tel quel, un texte technique devient le repli', () => {
    assert.equal(estSurPourEquipe('Reconnectez-vous.'), true);
    assert.equal(texteSurPourEquipe('Reconnectez-vous.', 'Réessayez.'), 'Reconnectez-vous.');
    assert.equal(texteSurPourEquipe('Refusé : le fil n\'est plus éligible', 'Camille a écrit entre-temps.'), 'Camille a écrit entre-temps.');
    assert.equal(texteSurPourEquipe('arret_actif', 'Le service est en pause.'), 'Le service est en pause.');
  });
});

// --- Garde des pages rendues (scripts/verifier-mots-equipe.ts) : extraction du HTML serveur et jugement avec la liste « en attente » ---

const PAGE = (corps: string, tete = '<title>Demandes</title>') => `<!DOCTYPE html><html><head>${tete}<style>.__className_x1{}</style><meta name="description" content="un dossier"></head><body>${corps}</body></html>`;
const AVEC_CONTENU = (coquille: string, contenu: string, tete?: string) => PAGE(`<header>${coquille}</header><main id="contenu">${contenu}</main>`, tete);

describe('extraction du HTML rendu', () => {
  it('lit le texte visible, title, aria-label, placeholder, alt et <title> ; sépare la coquille de la page', () => {
    const e = extraire(AVEC_CONTENU(
      '<nav aria-label="Sections"><a href="/dossiers" title="Les dossiers">Demandes</a></nav><input placeholder="Client, commande ou ticket">',
      '<h1>Camille E.</h1><img alt="un fil" src="x.png"><p aria-label="le passage">Bonjour</p>',
      '<title>Les exceptions · SAV Brow.X</title>',
    ));
    assert.equal(e.contenu, true);
    const mots = (zone: 'coquille' | 'page') => chercher(e, zone).trouvailles.map((t) => `${t.source}:${t.mot}`).sort();
    assert.deepEqual(mots('coquille'), ['placeholder:ticket', 'title:dossiers']);
    assert.deepEqual(mots('page'), ['<title>:exceptions', 'alt:fil', 'aria-label:passage']);
    assert.deepEqual(e.liens, ['/dossiers']);
  });

  it('ignore <script> et <style> (charge RSC, classes de police) et les <meta> de l\'en-tête', () => {
    const e = extraire(AVEC_CONTENU('', '<p>Bonjour</p><script>self.__next_f.push([1,"dossier colisee_en_attente passage"])</script>'));
    assert.deepEqual(chercher(e, 'page').trouvailles, []);
    assert.deepEqual(chercher(e, 'coquille').trouvailles, []);
  });

  it('garde le contenu des <template> et des <div hidden> du rendu en flux (le vrai texte des parties suspendues)', () => {
    const e = extraire(AVEC_CONTENU('', '<div hidden id="S:0"><p>Le dossier</p></div><template id="B:0"><p>un passage</p></template>'));
    assert.deepEqual(chercher(e, 'page').trouvailles.map((t) => t.mot), ['dossier', 'passage']);
  });

  it('rattache une partie suspendue (div hidden S:n posé en fin de body) à la zone de son emplacement, pas à la coquille', () => {
    const html = `<!DOCTYPE html><html><head><title>Réglages</title></head><body><header><template id="B:1"></template><span>En cours</span></header>
      <main id="contenu"><template id="B:2"></template><p>Chargement</p><!--/$--><template id="P:3"></template></main>
      <div hidden id="S:1"><span>Mode ombre</span></div><div hidden id="S:2"><p>Le dossier, au prochain passage</p></div><div hidden id="S:3"><p>un ticket</p></div>
      <div hidden id="S:9"><p>orphelin : un fil</p></div></body></html>`;
    const e = extraire(html);
    const mots = (zone: 'coquille' | 'page') => chercher(e, zone).trouvailles.map((t) => t.mot);
    assert.deepEqual(mots('coquille'), ['ombre', 'fil'], 'S:1 est dans la barre du haut, S:9 sans emplacement reste où il est (fin de body)');
    assert.deepEqual(mots('page'), ['dossier', 'passage', 'ticket']);
  });

  // Lot U1 (/dossiers) : parties suspendues d'un tableau, partie imbriquée arrivée avant son emplacement, ordre du document.
  it('partie suspendue d\'un tableau : <tbody id="S:n"> et <tr id="S:n"> se rattachent à la zone de leur emplacement P:n', () => {
    const e = extraire(`<html><head><title>x</title></head><body><header><span>Accueil</span></header>
      <main id="contenu"><table><tbody><template id="P:4"></template></tbody></table><table><tbody><template id="P:5"></template></tbody></table></main>
      <table hidden><tbody id="S:4"><tr><td>Le dossier</td></tr></tbody></table><table hidden><tr id="S:5"><td>un passage</td></tr></table></body></html>`);
    assert.deepEqual(chercher(e, 'coquille').trouvailles.map((t) => t.mot), [], 'rien du tableau ne compte pour la coquille');
    assert.deepEqual(chercher(e, 'page').trouvailles.map((t) => t.mot), ['dossier', 'passage']);
  });

  it('partie imbriquée arrivée AVANT la partie qui porte son emplacement : rattachée à la zone de cet emplacement, pas à la coquille', () => {
    const e = extraire(`<html><head><title>x</title></head><body><header><template id="B:1"></template></header>
      <main id="contenu"><template id="B:2"></template></main>
      <div hidden id="S:7"><p>le dossier</p></div>
      <div hidden id="S:2"><section><p>un passage</p><template id="B:7"></template></section></div>
      <div hidden id="S:1"><span>le jeton</span></div></body></html>`);
    assert.deepEqual(chercher(e, 'coquille').trouvailles.map((t) => t.mot), ['jeton']);
    assert.deepEqual(chercher(e, 'page').trouvailles.map((t) => t.mot), ['dossier', 'passage']);
  });

  it('fragments et liens rendus dans l\'ordre du document, même quand une partie est jugée en différé', () => {
    const e = extraire(`<html><head><title>x</title></head><body><main id="contenu"><template id="B:2"></template><p>premier</p></main>
      <div hidden id="S:7"><p>deuxième</p><a href="/a">lien a</a></div>
      <div hidden id="S:2"><p>troisième</p><template id="B:7"></template><a href="/b">lien b</a></div></body></html>`);
    assert.deepEqual(e.fragments.filter((f) => f.zone === 'page' && f.source === 'texte').map((f) => f.texte), ['premier', 'deuxième', 'lien a', 'troisième', 'lien b']);
    assert.deepEqual(e.liens, ['/a', '/b']);
  });

  it('les numéros du rendu en flux sont en hexadécimal : B:a / S:a (onzième partie) se rattachent aussi', () => {
    const e = extraire(`<html><head><title>x</title></head><body><header><template id="B:a"></template></header><main id="contenu"><template id="B:1f"></template></main>
      <div hidden id="S:a"><span>le jeton</span></div><div hidden id="S:1f"><p>un ticket</p></div></body></html>`);
    assert.deepEqual(chercher(e, 'coquille').trouvailles.map((t) => t.mot), ['jeton']);
    assert.deepEqual(chercher(e, 'page').trouvailles.map((t) => t.mot), ['ticket']);
  });

  it('un bloc « Détails techniques » fait échouer, même replié, accents et casse ignorés', () => {
    assert.ok(DETAILS_TECHNIQUES.test('details techniques'));
    for (const t of ['Détails techniques', 'DÉTAILS TECHNIQUES', 'Details  techniques']) {
      const e = extraire(AVEC_CONTENU('', `<details><summary>${t}</summary><p>Classé A</p></details>`));
      assert.equal(chercher(e, 'page').detailsTechniques, true, t);
    }
    const sans = extraire(AVEC_CONTENU('', '<details><summary>Ce que j\'ai vérifié</summary></details>'));
    assert.equal(chercher(sans, 'page').detailsTechniques, false);
  });

  it('une page sans main#contenu (connexion, redirection) n\'est pas une page de l\'application', () => {
    assert.equal(extraire(PAGE('<p>Connexion</p>')).contenu, false);
  });
});

describe('jugement avec la liste « en attente »', () => {
  const mot = (m: string): Mesure['trouvailles'][number] => ({ regle: 'x', mot: m, index: 0, extrait: m, zone: 'page', source: 'texte' });
  const propre = (nom: string): Mesure => ({ nom, statut: 200, trouvailles: [], detailsTechniques: false });
  const sale = (nom: string): Mesure => ({ nom, statut: 200, trouvailles: [mot('dossier')], detailsTechniques: false });

  it('un mot interdit sur une route qui n\'est pas en attente échoue', () => {
    const v = juger([sale('/dossiers')], new Set());
    assert.equal(v.echecs.length, 1);
    assert.match(v.echecs[0]!, /\/dossiers : 1 mot interdit/);
  });
  it('le même mot sur une route en attente est rapporté sans échouer', () => {
    const v = juger([sale('/dossiers')], new Set(['/dossiers']));
    assert.deepEqual(v.echecs, []);
    assert.equal(v.toleres.length, 1);
  });
  it('une entrée en attente devenue propre échoue : elle doit sortir de la liste', () => {
    const v = juger([propre('/dossiers')], new Set(['/dossiers']));
    assert.match(v.echecs[0]!, /à retirer de la liste/);
  });
  it('un « Détails techniques » sans aucun mot interdit échoue aussi', () => {
    const v = juger([{ ...propre('/dossiers'), detailsTechniques: true }], new Set());
    assert.match(v.echecs[0]!, /Détails techniques/);
  });
  it('une route absente, redirigée ou sans exemple échoue sauf en attente (vert creux refusé)', () => {
    const redirigee: Mesure = { nom: '/business', statut: 307, trouvailles: [], detailsTechniques: false };
    const sansExemple: Mesure = { nom: '/dossiers/[id]', statut: null, trouvailles: [], detailsTechniques: false, note: 'aucun exemple' };
    assert.equal(juger([redirigee, sansExemple], new Set()).echecs.length, 2);
    assert.deepEqual(juger([redirigee, sansExemple], new Set(['/business', '/dossiers/[id]'])).echecs, []);
  });
  it('la coquille se juge à part des routes', () => {
    const v = juger([sale(COQUILLE), propre('/dossiers')], new Set([COQUILLE]));
    assert.deepEqual(v.echecs, []);
    assert.deepEqual(v.propres, ['/dossiers']);
  });
  it('la liste « en attente » livrée ne nomme que la coquille et des routes connues, sans doublon', () => {
    const noms = new Set([COQUILLE, ...ROUTES.map((r) => r.nom)]);
    assert.deepEqual(EN_ATTENTE.filter((n) => !noms.has(n)), []);
    assert.equal(new Set(EN_ATTENTE).size, EN_ATTENTE.length);
  });
});

describe('verifier-mots-equipe : redirections suivies', () => {
  const B = 'http://127.0.0.1:3195';
  it('suit une redirection vers une autre page du site (307 de /clients/[empreinte] vers la fiche Shopify)', () => {
    assert.equal(cibleSuivie(B, '/clients/abc', '/clients/shopify/42'), '/clients/shopify/42');
    assert.equal(cibleSuivie(B, '/clients/abc', `${B}/clients/shopify/42?x=1`), '/clients/shopify/42?x=1');
  });
  it('ne suit ni la connexion, ni la garde de rôle vers l\'accueil, ni un autre site, ni une absence de Location', () => {
    assert.equal(cibleSuivie(B, '/clients/abc', '/connexion?suite=/clients/abc'), null);
    assert.equal(cibleSuivie(B, '/file', '/'), null);
    assert.equal(cibleSuivie(B, '/clients/abc', 'https://example.test/clients/shopify/42'), null);
    assert.equal(cibleSuivie(B, '/clients/abc', null), null);
  });
});

// Lot U7 : les textes de Brow.X (réponses types) contiennent leurs propres mots (« dossier », « passage du livreur ») : ils ne se réécrivent pas. Le champ
// éditable qui les porte (`data-texte-brow-x`) est ignoré, avec trois bornes : le porteur est le champ lui-même (textarea ou zone éditable), un seul
// par page, et seulement sur /modeles/[code]. Partout ailleurs, l'attribut fait échouer la garde.
describe('verifier-mots-equipe : texte de Brow.X dans l\'éditeur des réponses types (lot U7)', () => {
  const editable = '<div contenteditable="plaintext-only" data-texte-brow-x="" aria-label="Texte de la réponse">Votre dossier est suivi.</div>';

  it('le texte du champ éditable porteur n\'est pas lu, ses attributs et le reste de la page le sont', () => {
    const e = extraire(AVEC_CONTENU('', `<p>Un passage</p>${editable}`));
    assert.deepEqual(chercher(e, 'page').trouvailles.map((t) => `${t.source}:${t.mot}`), ['texte:passage']);
    assert.deepEqual(e.texteBrowX, { editables: 1, autres: 0 });
    const t = extraire(AVEC_CONTENU('', '<textarea data-texte-brow-x="" aria-label="le dossier">Votre dossier</textarea>'));
    assert.deepEqual(chercher(t, 'page').trouvailles.map((x) => `${x.source}:${x.mot}`), ['aria-label:dossier']);
  });

  it('un porteur qui n\'est pas un champ éditable est lu comme le reste et compté à part', () => {
    const e = extraire(AVEC_CONTENU('', '<p data-texte-brow-x="">Votre dossier</p><div contenteditable="false" data-texte-brow-x="">un passage</div>'));
    assert.deepEqual(chercher(e, 'page').trouvailles.map((t) => t.mot), ['dossier', 'passage']);
    assert.deepEqual(e.texteBrowX, { editables: 0, autres: 2 });
    const c = extraire(AVEC_CONTENU(editable, '<p>Bonjour</p>'));
    assert.deepEqual(c.texteBrowX, { editables: 0, autres: 1 }, 'dans la coquille : jamais exempté');
  });

  it('permis sur /modeles/[code] avec un seul champ ; ailleurs, deux champs ou un autre porteur : échec', () => {
    const un = extraire(AVEC_CONTENU('', editable));
    assert.equal(ROUTE_TEXTE_BROW_X, '/modeles/[code]');
    assert.equal(controleTexteBrowX('/modeles/[code]', un), null);
    assert.equal(controleTexteBrowX('/reglages', extraire(AVEC_CONTENU('', '<p>Bonjour</p>'))), null);
    assert.match(controleTexteBrowX('/reglages', un) ?? '', /texte de Brow\.X/);
    assert.match(controleTexteBrowX('/modeles/[code]', extraire(AVEC_CONTENU('', editable + editable))) ?? '', /texte de Brow\.X/);
    assert.match(controleTexteBrowX('/modeles/[code]', extraire(AVEC_CONTENU('', '<p data-texte-brow-x="">x</p>'))) ?? '', /texte de Brow\.X/);
    const v = juger([{ nom: '/reglages', statut: 200, trouvailles: [], detailsTechniques: false, texteBrowX: controleTexteBrowX('/reglages', un) }], new Set());
    assert.match(v.echecs[0] ?? '', /\/reglages : .*texte de Brow\.X/);
  });

  it('garde de source : l\'attribut n\'apparaît que dans components/editeur-modele.tsx', () => {
    const racine = new URL('../', import.meta.url);
    const trouves: string[] = [];
    const parcourir = (dossier: URL, rel: string) => {
      for (const nom of readdirSync(dossier)) {
        if (nom === 'node_modules' || nom.startsWith('.')) continue;
        const u = new URL(nom, dossier);
        if (statSync(u).isDirectory()) { parcourir(new URL(`${nom}/`, dossier), `${rel}${nom}/`); continue; }
        if (!/\.(tsx?|css)$/.test(nom) || nom.endsWith('.spec.ts')) continue;
        if (readFileSync(u, 'utf8').includes('data-texte-brow-x')) trouves.push(`${rel}${nom}`);
      }
    };
    for (const d of ['app/', 'components/', 'lib/']) parcourir(new URL(d, racine), d);
    assert.deepEqual(trouves, ['components/editeur-modele.tsx']);
  });
});

// Le texte écrit par une cliente (sa conversation, l'extrait d'Aujourd'hui) parle de « passage », de « dossier » ou de « ticket » : ce n'est pas le
// vocabulaire de l'application et il ne se réécrit pas (contrôle M1 sur l'application assemblée : la porte rougissait). Le porteur
// `data-texte-cliente` n'est pas lu dans la page ; dans la coquille, il est lu et fait échouer ; il n'apparaît que dans les composants qui
// affichent un message de cliente.
describe('verifier-mots-equipe : texte écrit par une cliente', () => {
  const message = '<p data-texte-cliente="">Je n’ai pas eu d’avis de passage, mon dossier est en exception ?</p>';

  it('dans la page, le texte du porteur n\'est pas lu ; le reste de la page l\'est', () => {
    const e = extraire(AVEC_CONTENU('', `<p>Un passage</p>${message}`));
    assert.deepEqual(chercher(e, 'page').trouvailles.map((t) => t.mot), ['passage']);
    assert.deepEqual(e.texteCliente, { page: 1, coquille: 0 });
    assert.equal(controleTexteBrowX('/dossiers/[id]', e), null);
  });

  it('dans la coquille, il est lu et fait échouer la route', () => {
    const e = extraire(AVEC_CONTENU(message, '<p>Bonjour</p>'));
    assert.deepEqual(e.texteCliente, { page: 0, coquille: 1 });
    assert.ok(chercher(e, 'coquille').trouvailles.length > 0);
    assert.match(controleTexteBrowX('/', e) ?? '', /texte de cliente dans la coquille/);
  });

  it('garde de source : l\'attribut n\'apparaît que dans les composants qui affichent un message de cliente', () => {
    const permis = new Set(['components/conversation-client.tsx', 'components/extrait-cliente.tsx', 'components/pieces-jointes.tsx', 'components/carte-service.tsx', 'components/reponse-simulee-vue.tsx', 'components/demandes-a-confirmer.tsx', 'app/(app)/dossiers/[id]/brouillon-gmail.tsx',
      'components/choix-fichiers.tsx', 'components/documents-commande.tsx', 'app/(app)/modeles/documents/page.tsx']); // DOCUMENTS-EQUIPE-1228 : noms de fichiers et de documents écrits par l'équipe ; brouillon Gmail de l'équipe (BROUILLON-PREVENIR-1222), écrit hors de l'application ; extrait d'Aujourd'hui depuis U8 ; cartes de « À confirmer » (CARTE-LISIBLE-1225) : cliente, Futurlog, réponse partie et titres de produits cités ; noms de pièces jointes (lot B) ; message simulé de la carte « Le service aurait… » et réponse écrite en lecture seule du bouton « Voir la réponse que le service aurait écrite » (le texte que la cliente lirait, pas du vocabulaire de l'application)
    const racine = new URL('../', import.meta.url);
    const trouves: string[] = [];
    const parcourir = (dossier: URL, rel: string) => {
      for (const nom of readdirSync(dossier)) {
        if (nom === 'node_modules' || nom.startsWith('.')) continue;
        const u = new URL(nom, dossier);
        if (statSync(u).isDirectory()) { parcourir(new URL(`${nom}/`, dossier), `${rel}${nom}/`); continue; }
        if (!/\.(tsx?|css)$/.test(nom) || nom.endsWith('.spec.ts')) continue;
        if (readFileSync(u, 'utf8').includes('data-texte-cliente')) trouves.push(`${rel}${nom}`);
      }
    };
    for (const d of ['app/', 'components/', 'lib/']) parcourir(new URL(d, racine), d);
    assert.ok(trouves.includes('components/conversation-client.tsx'), JSON.stringify(trouves));
    for (const f of trouves) assert.ok(permis.has(f), f);
  });
});
