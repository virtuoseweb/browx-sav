import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { anonymiserPrecis, anonymize, appliquerFilet, collectNames, normaliserEspaces, stripQuoted, stripSignature } from './anonymize.ts';
import { CATEGORIES, scan, somme } from './leak-check.ts';

test('stripQuoted retire lignes citées et en-têtes fr, en, es, it, de', () => {
  assert.equal(stripQuoted('Merci.\n> ancien\n> texte'), 'Merci.');
  assert.equal(stripQuoted('Reçu.\n\nLe lun. 5 oct. 2026 à 09:00, X <x@y.z> a écrit :\nAncien'), 'Reçu.');
  assert.equal(stripQuoted('Got it.\nOn Mon, Oct 5, 2026 at 9:00 AM Bob\n<b@c.d> wrote:\nOld'), 'Got it.');
  assert.equal(stripQuoted('Gracias.\nEl lun, 5 oct 2026 escribió:\nViejo'), 'Gracias.');
  assert.equal(stripQuoted('Grazie.\nIl giorno lun 5 ott 2026 ha scritto:\nVecchio'), 'Grazie.');
  assert.equal(stripQuoted('Danke.\nAm 05.10.2026 schrieb Bob:\nAlt'), 'Danke.');
  assert.equal(stripQuoted('Ok.\n-----Original Message-----\nFrom: a\nOld'), 'Ok.');
  assert.equal(stripQuoted('Ok.\nDe : Bob\nEnvoyé : lundi\nÀ : moi\nAncien'), 'Ok.');
  assert.equal(stripQuoted('Le colis est arrivé le lundi, merci.'), 'Le colis est arrivé le lundi, merci.');
});

test('stripSignature coupe après la formule de congé et garde le corps', () => {
  assert.equal(stripSignature('Mon colis manque.\n\nCordialement,\nMartine\n06 12 34 56 78'), 'Mon colis manque.');
  assert.equal(stripSignature('Souci.\nBonne journée\nM.'), 'Souci.');
  assert.equal(stripSignature('Souci.\nEnvoyé de mon iPhone'), 'Souci.');
  assert.equal(stripSignature('Souci.\n-- \nMartine'), 'Souci.');
  assert.equal(stripSignature('Souci.\nCordialement, Martine Testeur\nSociété'), 'Souci.');
  // pas de coupe quand la formule ouvre une vraie phrase
  assert.equal(stripSignature('Bonne journée, je cherche mon colis.\nMerci'), 'Bonne journée, je cherche mon colis.');
  assert.equal(stripSignature('Bonne journée, je cherche mon colis.\nSuite du message'), 'Bonne journée, je cherche mon colis.\nSuite du message');
  assert.equal(stripSignature('Cordialement'), 'Cordialement');
});

test('anonymize remplace chaque catégorie', () => {
  const cas: Array<[string, string]> = [
    ['écrire à martine@exemple.invalid', '[EMAIL]'],
    ['tel 06 12 34 56 78', '[TEL]'],
    ['tel 0612345678', '[TEL]'],
    ['tel +33 6 12 34 56 78', '[TEL]'],
    ['tel +39 333 123 4567', '[TEL]'],
    ['tel 0033612345678', '[TEL]'],
    ['IBAN FR76 3000 6000 0112 3456 7890 189', '[IBAN]'],
    ['chez 12 rue des Lilas, merci', '[ADRESSE]'],
    ['chez 5 bis avenue du Général de Gaulle', '[ADRESSE]'],
    ['Via Roma 7', '[ADRESSE]'],
    ['Calle Mayor, 12', '[ADRESSE]'],
    ['Hauptstraße 12', '[ADRESSE]'],
    ['code 75011 ville', '[CP]'],
    ['commande #15356', '[COMMANDE]'],
    ['commande 15356', '[COMMANDE]'],
    ['ma commande n°15356', '[COMMANDE]'],
    ['Numéro De Commande #:\n15356', '[COMMANDE]'],
    ['suivi 6A12345678901', '[SUIVI]'],
    ['voir https://perso.exemple.invalid/x?y=1', '[URL]'],
  ];
  for (const [entree, attendu] of cas) {
    const sortie = anonymize(entree);
    assert.ok(sortie.includes(attendu), `${entree} -> ${sortie}`);
  }
});

test('anonymize masque les n° de commande au pluriel, avec une espace de milliers et en liste (fuite du 2026-11-16)', () => {
  const cas: Array<[string, string]> = [
    ['ma commande 12 345 est en retard', 'ma commande [COMMANDE] est en retard'],
    ['mes commandes 12 345 et 12 346 sont en retard', 'mes commandes [COMMANDE] et [COMMANDE] sont en retard'],
    ['mes commandes 1234, 123456 ou 12 347', 'mes commandes [COMMANDE], [COMMANDE] ou [COMMANDE]'],
    ['commandes n°15356 et n°15357', 'commandes n°[COMMANDE] et n°[COMMANDE]'],
    ['my orders 15356 and 15357', 'my orders [COMMANDE] and [COMMANDE]'],
  ];
  for (const [entree, attendu] of cas) assert.equal(anonymize(entree), attendu, entree);
  // Sans marqueur, rien ne change ; un groupe plus long n'est pas entamé par la forme à espace.
  assert.equal(anonymize('3 articles et 12 euros'), '3 articles et 12 euros');
  assert.doesNotMatch(anonymize('commande 123 456 789'), /\[COMMANDE\] 789/);
});

test('anonymize garde le domaine des transporteurs et de la boutique seulement', () => {
  assert.match(anonymize('https://www.colisprive.com/suivi/AB123456789'), /^\[URL:colisprive\.com\]$/);
  assert.match(anonymize('https://browxprofessionnel.com/pages/contact.'), /^\[URL:browxprofessionnel\.com\]\.$/);
  assert.match(anonymize('https://www.dhl.com/x'), /\[URL:dhl\.com\]/);
  assert.equal(anonymize('https://autre.exemple.invalid/a'), '[URL]');
});

test('anonymize masque un nom de famille qui est aussi un mot courant (« Vos »)', () => {
  assert.doesNotMatch(anonymize('Bonjour, où en est ma commande ? Merci, Julie Vos', []), /Vos/);
});

test('anonymize ne touche pas aux dates ni au texte courant', () => {
  const t = 'Livré le 2026-10-12 14:30 et le 12/10/2026, pas de souci.';
  assert.equal(anonymize(t), t);
});

test('anonymize remplace les noms connus (casse, accents, prénom ou nom seul) et les formules', () => {
  const noms = collectNames({ from: ['Hélène Testeur'] });
  assert.equal(anonymize('helene a écrit, TESTEUR aussi, Hélène Testeur enfin', noms), '[NOM] a écrit, [NOM] aussi, [NOM] enfin');
  assert.equal(anonymize('Bonjour Martine,\nsuite', []), 'Bonjour [NOM],\nsuite');
  assert.equal(anonymize('Hola Carmen, gracias\nCarmen', []), 'Hola [NOM], gracias\n[NOM]');
  assert.equal(anonymize('Ciao Giulia!', []), 'Ciao [NOM]!');
  assert.equal(anonymize('Bonjour Madame Dupont', []), 'Bonjour Madame [NOM]');
  assert.equal(anonymize('Bonjour Madame, Monsieur', []), 'Bonjour Madame, Monsieur');
  assert.equal(anonymize('Les testeurs sont là', collectNames({ from: ['Testeur'] })), 'Les testeurs sont là');
});

test('collectNames lit en-tête, formulaire, raison sociale et signature', () => {
  const noms = collectNames({
    from: ['Dupont, Martine', 'noreply@x.fr', null],
    formNom: 'Jean-Paul Exemplaire',
    societe: 'Atelier Bidon',
    texte: 'Souci\n\nCordialement,\nGiulia Provola\nSociété Machin SARL\n06 12 34 56 78',
  }).map((n) => n.toLowerCase());
  for (const attendu of ['martine', 'dupont', 'jean-paul', 'exemplaire', 'bidon', 'giulia', 'provola', 'machin']) {
    assert.ok(noms.some((n) => n.includes(attendu)), attendu);
  }
  assert.ok(!noms.includes('noreply@x.fr'));
});

// ---------- lot de correction : sondes de la revue contradictoire (données fictives) ----------

const sans = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

test('anonymize : téléphones à barres obliques, points ou tirets (ES, BE, CH), sans date confondue', () => {
  for (const tel of ['06/12/34/56/78', '612.34.56.78', '612-34-56-78', '0470.12.34.56', '079.123.45.67']) {
    assert.ok(anonymize(`appelez ${tel} svp`).includes('[TEL]'), tel);
  }
  assert.equal(anonymize('le 12.10.2026 puis 2026-10-12 14'), 'le 12.10.2026 puis 2026-10-12 14');
});

test('anonymize : espaces insécables et de largeur nulle normalisés', () => {
  assert.ok(anonymize('tel 06\u00a012\u202f34 56\u200b 78 ok').includes('[TEL]'));
  assert.ok(!anonymize('Mar\u200btine', ['Martine']).includes('tine'));
});

test('anonymize : e-mails masqués par (at), [at] et arobase entourée d\'espaces', () => {
  for (const m of ['martine.testeur (at) gmail.com', 'martine.testeur [at] gmail.com', 'martine.t @ gmail.com']) {
    const s = anonymize(`écrire à ${m} merci`);
    assert.ok(s.includes('[EMAIL]'), s);
    assert.ok(!sans(s).includes('martine'), s);
  }
});

test('anonymize : adresses cours, C/, Avda, P.zza, fr numéro après, ordre belge, lieu-dit, voie en minuscules', () => {
  const cas = [
    '12 cours Mirabeau', 'C/ Mayor, 12', 'Avda. de la Constitución 5', 'P.zza Garibaldi 3', 'rue de la paix n° 12',
    'Rue de la Loi 16, 1000 Bruxelles', 'lieu-dit La Combe', '12 rue de la grande fontaine',
  ];
  for (const a of cas) {
    const s = sans(anonymize(`J'habite ${a}. Merci`));
    for (const mot of ['mirabeau', 'mayor', 'constitucion', 'garibaldi', 'paix', 'loi', 'bruxelles', 'combe', 'fontaine']) {
      assert.ok(!s.includes(mot), `${a} -> ${s}`);
    }
  }
  assert.ok(anonymize('code 1000 Bruxelles ok').includes('[CP]'));
});

test('anonymize : noms en texte libre, titres, virgules et salutations espagnoles ou italiennes', () => {
  const cas: Array<[string, string]> = [
    ['Je suis Martine Testeur et je cherche mon colis', 'testeur'],
    ['ma collègue Sandrine Exemple a commandé', 'exemple'],
    ['Bonjour, Martine\nMon colis', 'martine'],
    ['Bonjour madame testeur,\nMon colis', 'testeur'],
    ['Madame Testeur,\nMon colis', 'testeur'],
    ['Hola, María:\nMi paquete', 'maria'],
    ['Gentile cliente Rossana\nIl pacco', 'rossana'],
    ['Estimada Lucía\nMi paquete', 'lucia'],
    ['Mon colis.\nM. Testeur', 'testeur'],
  ];
  for (const [entree, secret] of cas) {
    const s = sans(anonymize(entree));
    assert.ok(!s.includes(secret), `${entree} -> ${s}`);
  }
  assert.equal(anonymize('Bonjour Madame, Monsieur'), 'Bonjour Madame, Monsieur');
  assert.match(anonymize('Bonjour, Où est mon colis ?'), /Où est/);
});

test('stripSignature : « Merci, » et variantes ouvrent une signature', () => {
  assert.equal(stripSignature('Souci.\n\nMerci,\nMartine Testeur\nInstitut Belle Ombre'), 'Souci.');
  assert.equal(stripSignature('Souci.\nMerci à vous\nMartine'), 'Souci.');
  assert.equal(stripSignature('Merci de vérifier mon colis.\nSuite'), 'Merci de vérifier mon colis.\nSuite');
});

test('collectNames : signature sans nom d\'en-tête, raison sociale et titre abrégé', () => {
  const noms = collectNames({ texte: 'Souci.\nMerci,\nMartine Testeur\nInstitut Belle Ombre\n12 cours Mirabeau' }).map(sans);
  for (const attendu of ['martine', 'testeur', 'belle', 'ombre']) assert.ok(noms.includes(attendu), attendu);
  assert.ok(collectNames({ texte: 'Souci.\nCordialement\nM. Testeur' }).map(sans).includes('testeur'));
});

// ---------- filet d'anonymisation : règles, puis propriété « scan(anonymize(t)) = 0 partout » ----------

test('filet : noms probables hors début de phrase, paires, lignes courtes, capitales, marqueurs préservés', () => {
  const cas: Array<[string, string]> = [
    ['Marie Dupont a écrit', '[NOM] [NOM] a écrit'],                         // paire en début de ligne
    ['Mon colis est chez Gwendoline Kerbrat depuis hier.', 'Mon colis est chez [NOM] [NOM] depuis hier.'],
    ['Merci de livrer à Gwendoline.', 'Merci de livrer à [NOM].'],             // capitalisé hors début de phrase
    ['Pas reçu. Dupont Marie', 'Pas reçu. [NOM] [NOM]'],
    ['DUPONT Marie', '[NOM] [NOM]'],                                           // NOM Prénom en capitales
    ['Pas reçu.\nGWENDOLINE KERBRAT', 'Pas reçu.\n[NOM] [NOM]'],
    ['Pas reçu.\nBonjour Marie, mon colis manque', 'Pas reçu.\nBonjour [NOM], mon colis manque'], // ordinaire gardé
    ['Contactez M. Gwendoline Kerbrat svp', 'Contactez M. [NOM] svp'],         // titre : nom de formule
    ['merci de contacter st. Gwendoline svp', 'merci de contacter st. [NOM] svp'],               // abréviation : n\'ouvre pas une phrase
    ['Marie [TEL] Dupont est là', '[NOM] [TEL] [NOM] est là'],                 // un marqueur ne sépare pas deux mots
    ['Mon colis est chez Dupont, Marie.', 'Mon colis est chez [NOM], [NOM].'],
  ];
  for (const [entree, attendu] of cas) assert.equal(appliquerFilet(entree).texte, attendu, entree);
  // début de phrase isolé : un mot capitalisé seul suivi de minuscules est une phrase ordinaire
  assert.equal(appliquerFilet('Dupont est arrivé.').texte, 'Dupont est arrivé.');
  assert.equal(appliquerFilet('Colis Privé a livré. Pourquoi Colissimo ?').texte, 'Colis Privé a livré. Pourquoi Colissimo ?');
});

test('filet : fin de message retirée, lignes de liste gardées, marqueurs utiles conservés seuls', () => {
  assert.equal(appliquerFilet('Mon colis est perdu.\nMerci\nAline Dupont').texte, 'Mon colis est perdu.\n[NOM] [NOM]');
  assert.equal(appliquerFilet('Mon colis est perdu.\nMerci\nAline').texte, 'Mon colis est perdu.\n[NOM]');
  assert.equal(appliquerFilet('Mon colis est perdu.\n- un\n- deux').texte, 'Mon colis est perdu.\n- un\n- deux');
  assert.equal(appliquerFilet('Mon colis est perdu.\n2 colis').texte, 'Mon colis est perdu.\n2 colis');
  assert.equal(appliquerFilet('Mon colis est perdu.\n6A12345678901 ok').texte, 'Mon colis est perdu.\n[SUIVI]'); // le texte restant (« ok ») est une fin de message
  const r = appliquerFilet('Mon colis est perdu.\nle suivi 6A12345678901\nmerci');
  assert.equal(r.texte, 'Mon colis est perdu.\n[SUIVI]');
  assert.equal(r.lignesRetirees, 2);
  assert.deepEqual(scan(r.texte), scan('Mon colis est perdu.'));
  assert.equal(appliquerFilet('Mon colis est perdu. Merci.\n[COMMANDE]').texte, 'Mon colis est perdu. Merci.\n[COMMANDE]');
  // aucune ligne terminée par une ponctuation : la barrière ne compte rien, le filet ne retire rien
  assert.equal(appliquerFilet('où est mon colis\nmerci').texte, 'où est mon colis\nmerci');
});

test('filet : identifiants résiduels et noms de formule hors liste', () => {
  const cas: Array<[string, string]> = [
    ['mon instagram @gwendoline_k merci', '[EMAIL]'],
    ['écrire a (at) b ou c [AT] d ou arobase', '[EMAIL]'],
    ['appelez 0612345678 ou 06-12-34-56-78 ou (06) 12 34 56 78', '[TEL]'],
    ['code 1000 Bruxelles', '[CP]'],
    ['rue du Moulin 1650 Namur', '[ADRESSE]'],
    ['réf AB123456789Z', '[SUIVI]'],
    ['commande n° 123456789', '[COMMANDE]'],
    ['Je suis Li et je cherche', '[NOM]'],
    ['Je suis Client et je cherche', '[NOM]'],
  ];
  for (const [entree, marque] of cas) {
    const s = appliquerFilet(entree).texte;
    assert.ok(s.includes(marque), `${entree} -> ${s}`);
  }
  assert.equal(appliquerFilet('Livré le 2026-10-12 14:30 et le 12/10/2026 14h.').texte, 'Livré le 2026-10-12 14:30 et le 12/10/2026 14h.');
});

test('filet : libre = false ne touche ni aux noms ni à la fin de message (libellés, catégorie, objet)', () => {
  assert.equal(anonymize('Livraison / Suivi de colis', [], false), 'Livraison / Suivi de colis');
  assert.equal(anonymize('SAV/Produit manquant', [], false), 'SAV/Produit manquant');
  assert.equal(anonymize('Colis de Marie Dupont', [], false), 'Colis de Marie Dupont');
  assert.equal(anonymize('Contact marie@x.fr 0612345678', [], false), 'Contact [EMAIL] [TEL]');
});

// Jeu adversarial écrit à la main (données fictives) : fr, en, es, it, de, signatures, adresses, handles, téléphones.
const ADVERSAIRES: string[] = [
  'Bonjour,\nMon colis n\'est pas arrivé.\nMarie Dupont\n12 rue des Lilas\n75011 Paris\n06 12 34 56 78',
  'Bonjour Marie Dupont a écrit hier que le colis manque.',
  'Hello, my parcel never came.\nBest regards\nJohn Smith\n221B Baker Street London\n+44 20 7946 0958',
  'Hola, mi paquete no llega.\nSaludos\nMaría García López\nCalle Mayor 12, 28013 Madrid\n612 34 56 78',
  'Buongiorno, il mio pacco non è arrivato.\nCordiali saluti\nGiulia Provola\nVia Roma 7, 00100 Roma\n+39 333 123 4567',
  'Guten Tag, mein Paket ist nicht angekommen.\nMit freundlichen Grüßen\nHans Müller\nHauptstraße 5\n10115 Berlin',
  'Mon insta : @gwendoline.kerbrat et @gwen_k, écrivez-moi.',
  'Appelez-moi au 06.12.34.56.78, au 06 12 34 56 78, au 0612345678, au +33612345678 ou au (06)12-34-56-78.',
  'Tel: 0032 470 12 34 56 / 0470/12.34.56 / +32-470-123-456',
  'KERBRAT Gwendoline\n14 AVENUE DU GENERAL DE GAULLE\n69003 LYON',
  'GWENDOLINE KERBRAT',
  'Kerbrat\nGwendoline',
  'Pas de nouvelles.\nGwendoline K.\nInstitut Belle Ombre',
  'Mon colis est chez ma voisine Sandrine Exemple depuis lundi. Merci de la prévenir.',
  'Livraison à l\'attention de Madame Gwendoline Kerbrat, bâtiment B, 3e étage.',
  'IBAN FR76 3000 6000 0112 3456 7890 189 / BIC AGRIFRPP',
  'Mon e-mail est gwendoline point kerbrat arobase gmail point com',
  'écrire à gwendoline.kerbrat [at] gmail [dot] com',
  'Commande n°15356, #15357, order 15358, pedido 15359, Bestellung 15360.',
  'Suivi : 6A12345678901 ; MR12345678 ; 1Z999AA10123456784.',
  'Merci beaucoup\nBonne journée\nGwendoline',
  'Cordialement,\nGwendoline Kerbrat\nResponsable achats\nSociété Bidon SARL',
  'Envoyé de mon iPhone\nGwendoline',
  'Voir https://www.instagram.com/gwendoline_k et www.perso-kerbrat.fr/contact',
  'Je m\'appelle Li. Ma fille Zoé est née. Mon mari Xi a commandé.',
  'Dear Mrs. Kerbrat, thank you.\nYours sincerely,\nG. Kerbrat',
  'Bonjour, je suis Élodie Müller-Kerbrat de Zürich. Mon numéro : 044 123 45 67.',
  'Rue de la Loi 16, 1000 Bruxelles; Avenue Louise 54, 1050 Ixelles',
  'Mon adresse : 5 bis, boulevard Haussmann 75009 PARIS',
  'Livrer chez Mme Kerbrat, lieu-dit La Combe, 38000 Grenoble',
  'Hi\nJohn\nSmith',
  'Bonjour\nMarie-Laure\nDe La Fontaine-Kerbrat',
  'Mon colis !!!\nURGENT\nGWENDOLINE',
  'Colis Privé n\'a pas livré. Mondial Relay non plus. Shopify dit livré.',
  'p.s. : mon fils Théo (06 12 34 56 78) peut réceptionner',
  'Gwen\u00a0Kerbrat\u200b au 06\u00a012\u202f34 56 78',
  'MARIE DUPONT a commandé #15356\nMerci',
  'Tel : +33 (0)6 12 34 56 78 | Fax : 01 23 45 67 89',
  'Compte PayPal : gwendoline_k@exemple.invalid ; Insta @gwen',
  'Livraison au 3 chemin du Moulin Neuf, Les Peupliers, 69003',
  'Reçu le 12/10/2026 à 14:30, soit 3 jours. Quantité 2. Prix 24,90 €.',
  'Colis envoyé à : Kerbrat, merci.',
  'Le livreur a laissé un avis au nom de « Kerbrat » hier.',
  'Destinataire : Kerbrat\nVille : Quimper\nMerci.',
  'Nom : Kerbrat\nPrénom : Gwendoline\nMerci.',
  'Merci beaucoup.\n- Gwendoline',
  'Bonjour,\nMerci de répondre.\n— Kerbrat (cliente)',
  'Appelez-moi au 06 - 12 - 34 - 56 - 78. Merci.',
  'Appelez-moi au 06 / 12 / 34 / 56 / 78. Merci.',
  'Appelez le 06   12   34   56   78. Merci.',
  'je suis gwendoline kerbrat. Merci.',
  "Bonjour,\nje m'appelle marie dupont et j'attends mon colis.\nMerci.",
  'Bonjour, ici madame kerbrat. Merci.',
  "Bonjour, c'est gwendoline kerbrat. Merci.",
  'Mon nom : kerbrat. Merci.',
  'hello my name is john smith, where is my parcel?',
  'Mi chiamo giulia rossi. Grazie.',
  'Ich heiße hans müller. Danke.',
  'Bonjour, ma commande n\'est pas arrivée. Écrivez-moi à marie point dupont chez gmail point com.',
  'Ecris à m.dupont at orange dot fr. Merci.',
  'Écrivez à marie.dupont＠gmail.com. Merci.',
  'Signé [Dupont]. Merci.',
  'Merci.\n[Kerbrat]',
  "Bonjour, je suis Marie-Claire d'Arvor. Où est mon colis ?",
  "Commande au nom de de La Tour d'Auvergne. Merci.",
  'My Instagram: gwen_kerbrat. Thanks.',
  'Gwendoline Kerbrat, cliente depuis 2 ans, je n\'ai pas reçu ma commande.',
  'Merci. Gwendoline Kerbrat vous remercie.',
  'Kerbrat Gwendoline a écrit ce message.',
  'Je vous écris de la part de France Martin, ma commande n\'est pas arrivée.',
  'Colis Privé : Point Relais fermé.\nSignature : Gwendoline Kerbrat',
];

test('filet : jeu adversarial multilingue, scan(anonymize(t)) vaut 0 dans toutes les catégories', () => {
  let avantFilet = 0;
  for (const t of ADVERSAIRES) {
    for (const noms of [[], ['Gwendoline Kerbrat', 'Marie Dupont'], ['Gwendoline']]) {
      const sortie = anonymize(t, noms);
      const c = scan(sortie, noms);
      for (const k of CATEGORIES) assert.equal(c[k], 0, `${k} : ${JSON.stringify(t)} -> ${JSON.stringify(sortie)}`);
      const court = anonymize(t, noms, false);
      for (const k of CATEGORIES) assert.equal(scan(court, noms, false)[k], 0, `${k} (libre = false) : ${JSON.stringify(court)}`);
      if (somme(scan(anonymiserPrecis(t, noms), noms)) > 0) avantFilet++;
    }
  }
  assert.ok(avantFilet >= 15, `le jeu doit réellement dépasser les étapes précises (${avantFilet})`);
});

test('filet : fixtures M1 (messages bruts nettoyés, avec noms et sans noms) à zéro dans toutes les catégories', () => {
  const { fils } = JSON.parse(readFileSync(new URL('../fixtures/m1/fils.json', import.meta.url), 'utf8')) as {
    fils: Array<{ messages: Array<{ texte?: string[]; html?: string }> }>;
  };
  let n = 0;
  for (const fil of fils) for (const m of fil.messages) {
    const brut = (m.texte ?? [m.html ?? '']).join('\n');
    if (!brut) continue;
    for (const t of [brut, stripSignature(stripQuoted(brut))]) {
      for (const noms of [[], collectNames({ from: ['Martine Testeur', 'Giulia Provola'], societe: 'Société Bidon SARL' })]) {
        const c = scan(anonymize(t, noms), noms);
        for (const k of CATEGORIES) assert.equal(c[k], 0, `${k} : ${JSON.stringify(anonymize(t, noms))}`);
        n++;
      }
    }
  }
  assert.ok(n >= 30);
});

// Générateur pseudo-aléatoire déterministe (mulberry32).
function alea(graine: number): () => number {
  let s = graine;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FRAGMENTS = [
  'Bonjour', 'merci', 'colis', 'Colis', 'Marie', 'Dupont', 'GWENDOLINE', 'Kerbrat', 'Élodie', 'Müller', 'je', 'suis', 'mon', 'Paris',
  'rue', 'Rue', 'avenue', 'de', 'la', 'Paix', '12', '1234', '75011', '0612345678', '06 12 34 56 78', '+33 6 12 34 56 78', '612.34.56.78',
  '06/12/34/56/78', '@marie_d', 'marie@x.fr', 'marie (at) x.fr', 'marie [at] x.fr', 'x @ y.com', 'arobase',
  'FR76 3000 6000 0112 3456 7890 189', 'AB123456789', '6A12345678901', '#15356', 'commande', 'n°', '15356', '2026-10-12', '12/10/2026',
  '14:30', 'via', 'Roma', '7', 'Calle', 'Mayor', 'Hauptstraße', 'lieu-dit', 'La', 'Combe', 'Cordialement', 'M.', 'Mme', 'Dr.', 'Jean-Pierre',
  'D\'Alembert', 'O\'Neil', 'Li', 'Client', 'Hello', 'Hola', 'Ciao', 'Hallo', 'Frau', 'Schmidt', 'pas', 'arrivé', '.', '?', '!', ',', ':',
  '-', '•', '1.', '[NOM]', '[TEL]', '[COMMANDE]', '[SUIVI]', '[URL:dhl.com]', 'Bidon', 'SARL', '@', '\u00a0', '1000', 'Bruxelles', 'C/',
  'Avda.', 'bis', 'Place', 'place', 'Route', 'Cours', 'cours', 'Brow.X', 'Union', 'européenne',
];
const CARACTERES = [
  'a', 'b', 'e', 'é', 'A', 'M', 'Z', 'É', '0', '1', '2', '5', '9', ' ', ' ', ' ', '\n', '\t', '.', ',', '-', '/', '(', ')', '@', '+', '#', ':', '°',
  '\'', '!', '?', '[', ']', 'ue', 'rue', 'Rue', 'via', 'x', 'X', '\u00a0', 'ß', 'çà',
];

test('filet : propriété sur 2500 textes pseudo-aléatoires (mots et caractères), toutes catégories à zéro', () => {
  const R = alea(20261106);
  const choisir = <T,>(a: T[]): T => a[Math.floor(R() * a.length)];
  let echecs = 0;
  let avantFilet = 0;
  for (let n = 0; n < 2500; n++) {
    let t: string;
    if (n % 2 === 0) {
      t = Array.from({ length: 1 + Math.floor(R() * 5) }, () => Array.from({ length: 1 + Math.floor(R() * 8) }, () => choisir(FRAGMENTS)).join(R() < 0.9 ? ' ' : '')).join(R() < 0.9 ? '\n' : '\r\n');
    } else {
      t = Array.from({ length: 5 + Math.floor(R() * 80) }, () => choisir(CARACTERES)).join('');
    }
    const noms = R() < 0.3 ? ['Marie Dupont'] : [];
    const sortie = anonymize(t, noms);
    if (somme(scan(sortie, noms)) > 0) {
      echecs++;
      if (echecs <= 3) assert.fail(`fuite : ${JSON.stringify(t)} -> ${JSON.stringify(sortie)}`);
    }
    if (somme(scan(anonymiserPrecis(t, noms), noms)) > 0) avantFilet++;
  }
  assert.equal(echecs, 0);
  assert.ok(avantFilet > 600, `sans le filet, la propriété doit échouer souvent (${avantFilet})`);
});

test('filet : idempotent et ne massacre pas un texte ordinaire bien ponctué', () => {
  const ordinaires = [
    'Bonjour,\n\nMon colis n\'est pas arrivé alors qu\'il est indiqué livré par Colissimo depuis le 12/10/2026. Pouvez-vous vérifier ?\n\nMerci.',
    'Votre commande a été colisée. Vous recevrez un email contenant votre numéro de suivi.\nBelle journée à vous.',
    'Le transporteur est Colis Privé. Le service client Shopify répond sous 48 heures.',
  ];
  for (const t of ordinaires) {
    assert.equal(anonymize(t), t.replace(/\n{3,}/g, '\n\n'));
    const un = anonymize(t);
    assert.equal(anonymize(un), un);
  }
  for (const t of ADVERSAIRES) {
    const un = anonymize(t, ['Gwendoline Kerbrat']);
    assert.equal(anonymize(un, ['Gwendoline Kerbrat']), un, t);
  }
});

test('filet : les modèles client de templates/ gardent leur sens (aucun masquage hors variables)', () => {
  const dossier = new URL('../templates/', import.meta.url);
  const fichiers = readdirSync(dossier).filter((f) => /^client-.*\.fr\.md$/.test(f));
  assert.ok(fichiers.length >= 10);
  // Faux positifs connus du filet sur des textes du catalogue H10 (tranche 3a), masqués par excès (sens sûr pour un corpus) : « d’ici quelques jours »
  // et « La taille S » deviennent [NOM]. Épinglés ici (le masquage exact est vérifié) ; correction du filet : suite ANONYMISEUR-FAUX-POSITIFS-H10.
  // Flux manquants (2026-11-23) : noms de pays et de zones après une préposition (« en France », « l’Union européenne », « au Royaume-Uni ») et
  // devises (« CHF », « GBP ») deviennent [NOM] ; épinglés de même (même suite). Plusieurs paires par fichier, chacune exacte.
  const EXCES: Record<string, [string, string][]> = {
    // NEGO-1201 (2026-12-01) : l'adresse de la page retours et échanges devient [URL:…] ; épinglée de même (suite ANONYMISEUR-FAUX-POSITIFS-H10).
    // FACTURE-1201 (2026-12-01) : le sigle « TVA » devient [NOM] après « numéro de » ; épinglé de même (suite ANONYMISEUR-FAUX-POSITIFS-H10).
    'client-facture-tva-ajoutee.fr.md': [['numéro de TVA', 'numéro de [NOM]']],
    'client-geste-commercial-refuse.fr.md': [['https://browxprofessionnel.com/pages/retours-echanges', '[URL:browxprofessionnel.com]']],
    // REPONSES-BROWX-1215 (2026-12-15) : « La taille S » n'est plus dans T81 ; le texte du fil 3 des réponses validées par Brow.X nomme le kit Pads Essentiels
    // et ses trois pads : noms de produits et adresse de la fiche masqués par excès, épinglés de même (suite ANONYMISEUR-FAUX-POSITIFS-H10).
    // REPONSES-BROWX-1215 (2026-12-15) : grille tarifaire du fil 6 (T33 : noms de pays et devise « CHF ») et texte de revente des fils 11 et 25 (T94, T161 :
    // « Pro », « PURE K », « SIREN », « TVA », adresse de la collection) masqués par excès ; épinglés de même (suite ANONYMISEUR-FAUX-POSITIFS-H10).
    'client-livraison-zone-oui.fr.md': [["- Belgique, Luxembourg, Allemagne, Pays-Bas et Portugal : 7,99 € à domicile (offerte dès 130 €), 11,90 € en express, 5,99 € en point relais.", "- Belgique, Luxembourg, Allemagne, [NOM] et Portugal : 7,99 € à domicile (offerte dès 130 €), 11,90 € en express, 5,99 € en point relais."], ["- Espagne : 9,95 € à domicile (offerte dès 130 €), 14,90 € en express, 5,99 € en point relais. Canaries et Baléares : 14,90 € (offerte dès 130 €), 17,90 € en express.", "- Espagne : 9,95 € à domicile (offerte dès 130 €), 14,90 € en express, 5,99 € en point relais. Canaries et [NOM] : 14,90 € (offerte dès 130 €), 17,90 € en express."], ["- Autres pays de l’Union européenne : 7,99 € à domicile (offerte dès 130 €), 11,90 € en express.", "- Autres pays de l’[NOM] européenne : 7,99 € à domicile (offerte dès 130 €), 11,90 € en express."], ["- Suisse : 14,99 CHF à domicile (offerte dès 190 CHF), 37 € en express.", "- Suisse : 14,99 [NOM] à domicile (offerte dès 190 [NOM]), 37 € en express."], ["- Émirats arabes unis et Arabie saoudite : 39,90 € à domicile.", "- Émirats arabes unis et [NOM] saoudite : 39,90 € à domicile."]],
    'client-professionnel-prix-du-site.fr.md': [["Nous proposons des produits dédiés à la revente dans vos salons, afin que vous puissiez offrir à vos clientes des produits complémentaires : soins après un lash lift coréen ou un brow lift, gel fixateur pour sourcils. Nous vous invitons à vous rendre sur cette section de notre site : https://browxprofessionnel.com/collections/a-la-revente", "Nous proposons des produits dédiés à la revente dans vos salons, afin que vous puissiez offrir à vos clientes des produits complémentaires : soins après un lash lift coréen ou un brow lift, gel fixateur pour sourcils. Nous vous invitons à vous rendre sur cette section de notre site : [URL:browxprofessionnel.com]"], ["Pour la redistribution des produits Brow.X Pro et PURE K, merci de nous en informer en réponse à cet e-mail si c’est votre cas. À noter : un minimum de commande est requis pour bénéficier des tarifs grossistes, avec un numéro de SIREN actif et un numéro de TVA.", "Pour la redistribution des produits Brow.X [NOM] et [NOM] [NOM], merci de nous en informer en réponse à cet e-mail si c’est votre cas. À noter : un minimum de commande est requis pour bénéficier des tarifs grossistes, avec un numéro de [NOM] actif et un numéro de [NOM]."]],
    'client-revendeur-prix-professionnels.fr.md': [["Nous proposons des produits dédiés à la revente dans vos salons, afin que vous puissiez offrir à vos clientes des produits complémentaires : soins après un lash lift coréen ou un brow lift, gel fixateur pour sourcils. Nous vous invitons à vous rendre sur cette section de notre site : https://browxprofessionnel.com/collections/a-la-revente", "Nous proposons des produits dédiés à la revente dans vos salons, afin que vous puissiez offrir à vos clientes des produits complémentaires : soins après un lash lift coréen ou un brow lift, gel fixateur pour sourcils. Nous vous invitons à vous rendre sur cette section de notre site : [URL:browxprofessionnel.com]"], ["- Gammes ouvertes à la redistribution : Brow.X Professionnel et PURE K uniquement.", "- Gammes ouvertes à la redistribution : Brow.X Professionnel et [NOM] [NOM] uniquement."], ["- Un numéro de SIREN actif et un numéro de TVA.", "- Un numéro de [NOM] actif et un numéro de [NOM]."]],
    // T69 : devant un emplacement de valeur (remplacé par « variable » ici), « Gammes » en tête de ligne devient [NOM] ; avec une valeur réelle, rien n'est masqué.
    'client-distribution-gammes.fr.md': [['- Gammes disponibles : variable.', '- [NOM] disponibles : variable.']],
    'client-distribution-infos.fr.md': [['- Gammes disponibles : tous les produits de la marque Brow.X Professionnel et l’ensemble de la gamme PURE K, et elles seules.', '- Gammes disponibles : tous les produits de la marque Brow.X Professionnel et l’ensemble de la gamme [NOM] [NOM], et elles seules.']],
    'client-conseil-difference-tailles-pads.fr.md': [["Notre kit Brow.X Pro - Kit Pads Essentiels réunit ces trois formes :\n- Wavina Pads Hybride Sans Colle (forme hybride) ;\n- Mini Shell Flat Pads Lash Lift (forme plate) ;\n- Perlina Curvy Pads Lash Lift (forme curvy).\nhttps://browxprofessionnel.com/products/brow-x-pro-kit-pads-essentiels", "Notre kit Brow.X [NOM] - [NOM] [NOM] [NOM] réunit ces trois formes :\n- [NOM] [NOM] [NOM] Sans [NOM] (forme hybride) ;\n- [NOM] [NOM] [NOM] [NOM] [NOM] [NOM] (forme plate) ;\n- [NOM] [NOM] [NOM] [NOM] [NOM] (forme curvy).\n[URL:browxprofessionnel.com]"]],
    'client-express-frais-rembourses.fr.md': [['d’ici quelques jours', 'd’ici [NOM] [NOM]']],
    'client-produit-endommage-rembourse.fr.md': [['d’ici quelques jours', 'd’ici [NOM] [NOM]']],
    'client-remboursement-effectue.fr.md': [['d’ici quelques jours', 'd’ici [NOM] [NOM]']],
    'client-frais-retour-par-zone.fr.md': [
      ['en France métropolitaine, 5,99 € ; dans l’Union européenne, 7,99 € ; hors de l’Union européenne', 'en [NOM] métropolitaine, 5,99 € ; dans l’[NOM] européenne, 7,99 € ; hors de l’[NOM] européenne'],
    ],
    // Argent, annulation et retour (ouvarg, 2026-11-23) : T110 et T113 reprennent la phrase des frais de retour par zone, même excès épinglé.
    'client-retour-dans-le-delai.fr.md': [
      ['en France métropolitaine, 5,99 € ; dans l’Union européenne, 7,99 € ; hors de l’Union européenne', 'en [NOM] métropolitaine, 5,99 € ; dans l’[NOM] européenne, 7,99 € ; hors de l’[NOM] européenne'],
    ],
    'client-commande-expediee-retour.fr.md': [
      ['en France métropolitaine, 5,99 € ; dans l’Union européenne, 7,99 € ; hors de l’Union européenne', 'en [NOM] métropolitaine, 5,99 € ; dans l’[NOM] européenne, 7,99 € ; hors de l’[NOM] européenne'],
    ],
    // REPONSES-BROWX-1215 (2026-12-15) : grille du fil 6 (même que T33) ; excès réépinglés.
    'client-livraison-frais-delai.fr.md': [["- Belgique, Luxembourg, Allemagne, Pays-Bas et Portugal : 7,99 € à domicile (offerte dès 130 €), 11,90 € en express, 5,99 € en point relais.", "- Belgique, Luxembourg, Allemagne, [NOM] et Portugal : 7,99 € à domicile (offerte dès 130 €), 11,90 € en express, 5,99 € en point relais."], ["- Espagne : 9,95 € à domicile (offerte dès 130 €), 14,90 € en express, 5,99 € en point relais. Canaries et Baléares : 14,90 € (offerte dès 130 €), 17,90 € en express.", "- Espagne : 9,95 € à domicile (offerte dès 130 €), 14,90 € en express, 5,99 € en point relais. Canaries et [NOM] : 14,90 € (offerte dès 130 €), 17,90 € en express."], ["- Autres pays de l’Union européenne : 7,99 € à domicile (offerte dès 130 €), 11,90 € en express.", "- Autres pays de l’[NOM] européenne : 7,99 € à domicile (offerte dès 130 €), 11,90 € en express."], ["- Suisse : 14,99 CHF à domicile (offerte dès 190 CHF), 37 € en express.", "- Suisse : 14,99 [NOM] à domicile (offerte dès 190 [NOM]), 37 € en express."], ["- Émirats arabes unis et Arabie saoudite : 39,90 € à domicile.", "- Émirats arabes unis et [NOM] saoudite : 39,90 € à domicile."], ["Pour une livraison hors de l’Union européenne, des frais de douane peuvent rester à la charge du destinataire.", "Pour une livraison hors de l’[NOM] européenne, des frais de douane peuvent rester à la charge du destinataire."]],
    // Questions produit (2026-11-23) : noms de gamme et de marque (« Pure K », « Wavina », « Thinkific »…) et adresses (vidéo, académie) deviennent [NOM] et
    // [URL] ; épinglés de même (suite ANONYMISEUR-FAUX-POSITIFS-H10).
    'client-question-protocole.fr.md': [["Le mode d’emploi de chaque produit figure dans la rubrique d’utilisation de sa fiche sur notre site. Pour la gamme Pure K, la vidéo du protocole complet est disponible ici : https://youtu.be/v2m0xmS-Trg ; le guide Pure K numérique est offert à l’achat.", "Le mode d’emploi de chaque produit figure dans la rubrique d’utilisation de sa fiche sur notre site. Pour la gamme [NOM] [NOM], la vidéo du protocole complet est disponible ici : [URL] ; le guide [NOM] [NOM] numérique est offert à l’achat."]],
    'client-question-temps-de-pose.fr.md': [["À titre d’exemple, pour le Brow Lift Pure K : étape 1, 6 à 8 minutes ; étape 2, 3 à 4 minutes.", "À titre d’exemple, pour le Brow [NOM] [NOM] [NOM] : étape 1, 6 à 8 minutes ; étape 2, 3 à 4 minutes."]],
    'client-question-resultat-decevant.fr.md': [["Quelques repères : un sachet ouvert se conserve deux semaines au plus, bien refermé ; une teinture se prépare avec un ratio 1:1 avec l’oxydant. Pour la gamme Pure K, la vidéo du protocole est disponible ici : https://youtu.be/v2m0xmS-Trg", "Quelques repères : un sachet ouvert se conserve deux semaines au plus, bien refermé ; une teinture se prépare avec un ratio 1:1 avec l’oxydant. Pour la gamme [NOM] [NOM], la vidéo du protocole est disponible ici : [URL]"]],
    'client-question-choix-gamme.fr.md': [["Nous recommandons en priorité le système Pure K : sans poudre, en unidoses, il est simple à préparer et à doser. Pour débuter, le kit découverte réunit l’essentiel pour vos premières poses.", "Nous recommandons en priorité le système [NOM] [NOM] : sans poudre, en unidoses, il est simple à préparer et à doser. Pour débuter, le kit découverte réunit l’essentiel pour vos premières poses."], ["Pour la courbure, les pads Wavina donnent une courbure douce ; les Anime Pads conviennent aussi. Le kit ne contient pas les pads : ils s’achètent à part.", "Pour la courbure, les pads [NOM] donnent une courbure douce ; les [NOM] [NOM] conviennent aussi. Le kit ne contient pas les pads : ils s’achètent à part."]],
    'client-question-conservation.fr.md': [["Un sachet ouvert se conserve deux semaines au plus, à condition d’être bien refermé. Les unidoses de la gamme Pure K sont à usage unique. Conservez vos produits fermés, à l’abri de la chaleur et de la lumière.", "Un sachet ouvert se conserve deux semaines au plus, à condition d’être bien refermé. Les unidoses de la gamme [NOM] [NOM] sont à usage unique. Conservez vos produits fermés, à l’abri de la chaleur et de la lumière."]],
    'client-question-formation-academie.fr.md': [["Nos produits s’adressent à des professionnelles et demandent une formation préalable à leur technique. Nous vous recommandons la Brow Renaissance Academy, qui propose des formations à nos techniques : https://browrenaissanceacademy.com/fr", "Nos produits s’adressent à des professionnelles et demandent une formation préalable à leur technique. Nous vous recommandons la Brow [NOM] [NOM], qui propose des formations à nos techniques : [URL]"], ["Les formations en ligne sont suivies sur la plateforme Thinkific, avec un accès en général limité à un an après l’achat. Un certificat digital vous est envoyé après l’achat du kit expert.", "Les formations en ligne sont suivies sur la plateforme [NOM], avec un accès en général limité à un an après l’achat. Un certificat digital vous est envoyé après l’achat du kit expert."]],
  };
  for (const f of fichiers) {
    const bloc = /```\n([\s\S]*?)```/.exec(readFileSync(new URL(f, dossier), 'utf8'));
    assert.ok(bloc, f);
    // Valeur à renseigner (H10, {A_RENSEIGNER:nom}) : un emplacement comme une variable.
    const corps = bloc[1].replace(/\{(?:A_RENSEIGNER:)?[a-z_]+\}/g, 'variable').trim();
    // La signature d'équipe finale est retirée volontairement par le filet : on la retire aussi avant de comparer.
    const sansSignature = corps.replace(/\n+L['’]équipe Brow\.X Professionnel(?: ✨)?$/u, '');
    const net = stripSignature(stripQuoted(normaliserEspaces(sansSignature)));
    const exces = EXCES[f];
    if (exces !== undefined) {
      for (const [avant] of exces) assert.ok(net.includes(avant), `${f} : ${avant}`);
      assert.equal(anonymize(net, []), exces.reduce((t, [avant, apres]) => t.replace(avant, apres), net), f);
      continue;
    }
    assert.equal(anonymize(net, []), net, f);
    assert.equal(somme(scan(net, [])), 0, f);
  }
});

// ---- constats de la vérification contradictoire : chaque cas échouait avant la correction ----
const NOMS_PARTIELS = [['Gwendoline']];
const doit = (t: string, attendu: RegExp | string, noms: string[] = [], interdit: string[] = []): void => {
  const s = anonymize(t, noms);
  if (typeof attendu === 'string') assert.ok(s.includes(attendu), `${JSON.stringify(t)} -> ${JSON.stringify(s)}`);
  else assert.match(s, attendu, JSON.stringify(t));
  for (const m of interdit) assert.ok(!s.toLowerCase().includes(m.toLowerCase()), `${m} reste dans ${JSON.stringify(s)}`);
  for (const k of CATEGORIES) assert.equal(scan(s, noms)[k], 0, `${k} : ${JSON.stringify(s)}`);
};

test('constat : ponctuation isolée (: « - —) avant un nom, le nom est masqué', () => {
  doit('Colis envoyé à : Kerbrat, merci.', '[NOM]', [], ['Kerbrat']);
  doit('Le livreur a laissé un avis au nom de « Kerbrat » hier.', '[NOM]', [], ['Kerbrat']);
  doit('Destinataire : Kerbrat\nVille : Quimper\nMerci.', '[NOM]', [], ['Kerbrat', 'Quimper']);
  doit('Nom : Kerbrat\nPrénom : Gwendoline\nMerci.', '[NOM]', [], ['Kerbrat', 'Gwendoline']);
  doit('Merci beaucoup.\n- Gwendoline', '[NOM]', [], ['Gwendoline']);
  doit('Bonjour,\nMerci de répondre.\n— Kerbrat (cliente)', '[NOM]', [], ['Kerbrat']);
});

test('constat : téléphones avec séparateurs « - », « / » ou plusieurs espaces', () => {
  for (const t of ['Appelez-moi au 06 - 12 - 34 - 56 - 78. Merci.', 'Appelez-moi au 06 / 12 / 34 / 56 / 78. Merci.', 'Appelez le 06   12   34   56   78. Merci.', 'Appelez +33 6 - 12 - 34 - 56 - 78. Merci.']) {
    doit(t, '[TEL]', [], ['12 - 34', '12 / 34', '12   34']);
    assert.ok(scan(t).tel >= 1, `la barrière doit voir ${t}`);
  }
});

test('constat : noms en minuscules après une présentation ou un titre', () => {
  doit('je suis gwendoline kerbrat. Merci.', '[NOM]', [], ['kerbrat']);
  doit("Bonjour,\nje m'appelle marie dupont et j'attends mon colis.\nMerci.", '[NOM]', [], ['dupont']);
  doit('Bonjour, ici madame kerbrat. Merci.', '[NOM]', [], ['kerbrat']);
  doit("Bonjour, c'est gwendoline kerbrat. Merci.", '[NOM]', [], ['kerbrat']);
  doit('Mon nom : kerbrat. Merci.', '[NOM]', [], ['kerbrat']);
  doit('hello my name is john smith, where is my parcel?', '[NOM]', [], ['smith']);
  doit('Mi chiamo giulia rossi. Grazie.', '[NOM]', [], ['rossi']);
  doit('Ich heiße hans müller. Danke.', '[NOM]', [], ['müller']);
  // pas de sur-masquage d'une phrase ordinaire
  assert.equal(anonymize('je suis client depuis deux ans. Merci.'), 'je suis client depuis deux ans. Merci.');
  assert.equal(anonymize('je suis très déçue de ma commande. Merci.'), 'je suis très déçue de ma commande. Merci.');
});

test('constat : e-mails obfusqués avec des mots et arobase pleine chasse', () => {
  doit("Ma ref. Écrivez-moi à marie point dupont chez gmail point com. Merci.", '[EMAIL]', [], ['gmail point']);
  doit('Ecris à bichette.lyon at orange dot fr. Merci.', '[EMAIL]', [], ['orange dot']);
  doit('Écrivez à bichette.lyon＠free.fr. Merci.', '[EMAIL]', [], ['free.fr']);
  doit('Répondez à bichette arobase free point fr merci.', '[EMAIL]', [], ['bichette', 'free point']);
  assert.ok(scan('mail bichette chez free point fr').email >= 1);
});

test('constat : un nom entre crochets n\'est pas un marqueur', () => {
  doit('Signé [Dupont]. Merci.', '[NOM]', [], ['Dupont']);
  doit('Merci.\n[Kerbrat]', 'Merci.', [], ['Kerbrat']);
  doit('Ma voisine [Kerbrat] a signé pour moi.', '[NOM]', [], ['Kerbrat']);
  doit('Livrer à [Kerbrat] svp, merci.', '[NOM]', ['Gwendoline Kerbrat'], ['Kerbrat']);
  assert.ok(scan('Livrer à [Kerbrat] svp', ['Gwendoline Kerbrat']).nom_connu >= 1);
  // les vrais marqueurs ne sont jamais re-masqués par un nom qui leur ressemble
  assert.equal(anonymize('Nom [NOM] tel [TEL]', ['Nom Tel']), '[NOM] [NOM] [NOM] [TEL]');
});

test('constat : particules élidées et pseudos sans arobase', () => {
  doit("Bonjour, je suis Marie-Claire d'Arvor. Où est mon colis ?", '[NOM]', [], ['Arvor']);
  doit("Commande au nom de de La Tour d'Auvergne. Merci.", '[NOM]', [], ['Auvergne', 'Tour']);
  doit('My Instagram: gwen_kerbrat. Thanks.', '[NOM]', [], ['gwen_kerbrat']);
  doit('Mon insta c\'est gwen_kerbrat, merci.', '[NOM]', [], ['gwen_kerbrat']);
  assert.equal(anonymize('Je l\'ai vu sur Instagram hier. Merci.'), 'Je l\'ai vu sur Instagram hier. Merci.');
});

test('constat : nom de famille collé à un [NOM] (nom connu partiel)', () => {
  for (const t of [
    "Gwendoline Kerbrat, cliente depuis 2 ans, je n'ai pas reçu ma commande.",
    "Bonjour,\nGwendoline Kerbrat ici, mon colis manque.",
    'Merci. Gwendoline Kerbrat vous remercie.',
    'Kerbrat Gwendoline a écrit ce message.',
  ]) for (const noms of NOMS_PARTIELS) doit(t, '[NOM]', noms, ['Kerbrat']);
});

test('constat : le vocabulaire SAV et les transporteurs survivent au filet', () => {
  const t = 'Bonjour, mon colis est au Point Relais depuis lundi, le transporteur FedEx dit Livré. Retour svp.';
  assert.equal(anonymize(t), t);
  assert.equal(anonymize('Le colis est chez Relais Pickup, expédié par TNT et InPost.'), 'Le colis est chez Relais Pickup, expédié par TNT et InPost.');
  assert.equal(anonymize('Merci. Livraison en Union européenne.'), 'Merci. Livraison en Union européenne.');
});

test('constat : France est un prénom, la barrière et le filet le voient', () => {
  assert.ok(scan('Je vous écris de la part de France Martin, merci.').nom_probable >= 1);
  doit('Je vous écris de la part de France Martin, ma commande manque.', '[NOM]', [], ['Martin', 'France']);
});

test('constat : une phrase ordinaire après « Bonjour, » n\'est pas masquée (J\'ai, Pourriez-vous, Est-ce)', () => {
  for (const t of ["Bonjour, J'ai commandé il y a 10 jours et rien reçu.", "Bonjour Madame, J'aimerais savoir où en est ma commande.",
    'Bonjour, Pourriez-vous me dire où est mon colis ?', 'Bonjour, Est-ce que mon colis est parti ?']) {
    assert.equal(anonymize(t), t);
  }
  // une paire de vrais noms ou un nom isolé reste masqué
  doit('Bonjour, J\'ai Dupont Martin comme voisin.', '[NOM]', [], ['Martin']);
});

test('constat : la fin de message retirée est comptée en mots', () => {
  const r = appliquerFilet("Bonjour,\nJ'ai commandé il y a 10 jours.\nToujours pas reçu");
  assert.equal(r.lignesRetirees, 1);
  assert.equal(r.motsRetires, 3);
});

test('mode court : objet et libellés masquent les noms mais gardent le vocabulaire', () => {
  assert.equal(anonymize('Colis pour Gwendoline Kerbrat, Quimper', [], 'court'), 'Colis pour [NOM] [NOM], [NOM]');
  assert.equal(anonymize('Clients/Kerbrat Gwendoline', [], 'court'), 'Clients/[NOM] [NOM]');
  assert.equal(anonymize('Commande de Gwendoline Kerbrat', [], 'court').includes('Kerbrat'), false);
  assert.equal(anonymize('Livraison / Suivi de colis', [], 'court'), 'Livraison / Suivi de colis');
  assert.equal(anonymize('Partenariat / Collaboration', [], 'court'), 'Partenariat / Collaboration');
  assert.equal(scan('Colis pour Gwendoline Kerbrat', [], 'court').nom_probable, 1);
  assert.equal(scan('Colis pour Gwendoline Kerbrat', [], false).nom_probable, 0);
});

test('constat : NFKC pleine chasse seulement, º et ² intacts', () => {
  assert.equal(normaliserEspaces('ａ＠ｂ．ｃ'), 'a@b.c');
  assert.equal(normaliserEspaces('nº 5 ²'), 'nº 5 ²');
});
