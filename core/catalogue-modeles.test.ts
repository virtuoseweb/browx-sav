// Catalogue H10 (tranche 3a, décisions H9, H10, H11) : gabarits de templates/ et données de core/catalogue-modeles.ts, marqueur de valeur à renseigner.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { CODES_NOUVEAUX, FAMILLES_MODELES, MODELES_CATALOGUE } from './catalogue-modeles.ts';
import {
  CODES_MODELE, DOSSIER_MODELES, ErreurModele, EXEMPLE_NOUVEAU, FORMAT_CODE_MODELE, VARIABLES_PERMISES, estCodeModele, estCodeNouveau, fichierDuModele, lireMd,
  marqueursDe, marqueursDeclares, montrerMarqueur, rendreExemple, rendreMessageDe, rendreNouveauDe, rendreTicketDe, texteEnvoye, validerModele, valeursEffacees,
} from './modeles.ts';
import type { CodeNouveau } from './modeles.ts';
import { MODELES } from './route/types.ts';

const erreur = (code: string, variables?: string[]) => (e: unknown): boolean => {
  assert.ok(e instanceof ErreurModele, String(e));
  assert.equal(e.code, code);
  if (variables) assert.deepEqual(e.variables, variables);
  return true;
};
const BLOC = /^```[^\n]*\n([\s\S]*?)\n```$/m;
const bloc = (md: string): string => BLOC.exec(md)![1]!;
// Le marqueur remplacé par une valeur saisie : ce que fait l'enregistrement par l'équipe (application, commandes-modeles.ts).
const remplacer = (md: string, valeurs: Record<string, string>): string =>
  md.replace(/\{A_RENSEIGNER:([a-z_]+)\}/g, (m, n: string) => valeurs[n] ?? m);

describe('catalogue H10 : codes, fichiers, données', () => {
  // Flux manquants (2026-11-23) : onze codes nouveaux de plus (T86, T91 à T96, T98 à T101) ; T87 à T90 et T97 non livrés (tasks/todo.md).
  // Questions produit (2026-11-23) : neuf de plus (T120 à T128) ; argent : sept de plus (T110 à T116).
  it('129 modèles, codes uniques à la forme T<n> ou F<n> ; T18 à T22, T66, T150, T160 à T165, T170, T180 à T187 et T38 du routeur, les 102 autres nouveaux (dont T190 à T194, REPONSES-TYPES-1223, et T200, PRODUIT-MANQUANT-1228) (T14, F6, F7, F9, T23 à T92 sauf T38 et T66, T86, T98 à T96, T98 à T101, T110 à T116, T120 à T128, T140 à T143) ; aucun nouveau dans MODELES', () => {
    assert.equal(MODELES_CATALOGUE.length, 129); // REPONSES-TYPES-1223 (2026-12-23) : T190 à T194, réponses types sans chemin automatique ; SUIVI-SANS-LIEN-1202 (2026-12-02) : T184 à T187, codes du routeur ; ARTICLE-MANQUANT-SANS-NUMERO-1202 (2026-12-02) : T183, code du routeur ; F9-TICKET-RETOUR-1202 (2026-12-02) : F9, code nouveau ; MODELES-MANQUANTS-1202 (2026-12-02) : T180 à T182, codes du routeur ; FACTURE-1201 (2026-12-01) : T170, code du routeur ; signalements (2026-11-24) : T140 à T143 ; SUIVI-LIVRE-1126 (2026-11-26) : T150, code du routeur ; NEGO-1201 (2026-12-01) : T160 à T165, codes du routeur
    const codes = MODELES_CATALOGUE.map((m) => m.code);
    assert.equal(new Set(codes).size, 129);
    for (const c of codes) assert.match(c, FORMAT_CODE_MODELE, c);
    for (const c of CODES_MODELE) assert.match(c, FORMAT_CODE_MODELE, c);
    assert.deepEqual(codes.filter((c) => Object.hasOwn(MODELES, c)).sort(), ['T150', 'T160', 'T161', 'T162', 'T163', 'T164', 'T165', 'T170', 'T18', 'T180', 'T181', 'T182', 'T183', 'T184', 'T185', 'T186', 'T187', 'T19', 'T20', 'T21', 'T22', 'T24', 'T38', 'T66']); // RELANCE-PIECES-REPONSE-1221 : T24, émis aussi par le routeur
    assert.equal(CODES_NOUVEAUX.length, 105); // REPONSES-TYPES-1223 (2026-12-23) : T190 à T194 ; RELANCE-PIECES-REPONSE-1221 : T24 sorti, code du routeur ; // COLIS-BLOQUE-RUPTURE-1202 : T38, code du routeur (décision 37) ; F9 : F9-TICKET-RETOUR-1202
    for (const c of CODES_NOUVEAUX) assert.ok(!Object.hasOwn(MODELES, c) && estCodeModele(c) && estCodeNouveau(c), c);
    assert.ok(!estCodeModele('T87') && !estCodeModele('T97') && !estCodeModele('T17'));
    assert.ok(estCodeModele('F9') && estCodeNouveau('F9')); // F9-TICKET-RETOUR-1202 : ticket du geste « retour »
    // Décision de Brow.X du 2026-11-30 : F8, relance de la réclamation F1, est un code de ticket (hors catalogue).
    assert.ok(estCodeModele('F8'));
  });

  it('chaque modèle : nom pour l\'équipe, famille connue, fichier existant, variables du texte = variables déclarées, marqueurs du texte = valeurs « texte »', () => {
    for (const m of MODELES_CATALOGUE) {
      assert.ok(m.nom.length > 3, m.code);
      assert.ok(FAMILLES_MODELES.includes(m.famille), m.code);
      const md = lireMd(m.fichier);
      const texte = `${bloc(md)}\n${/^Objet : `([^`]+)`/m.exec(md)?.[1] ?? ''}`;
      const variables = new Set([...texte.matchAll(/\{([a-z_]+)\}/g)].map((x) => x[1]!));
      assert.deepEqual([...variables].sort(), [...m.variables].sort(), m.code);
      assert.deepEqual(marqueursDe(texte).sort(), m.valeurs.filter((v) => v.emplacement === 'texte').map((v) => v.nom).sort(), m.code);
      for (const v of m.valeurs) assert.ok(v.description.length > 10 && !/[@#]\d|\d{5}/.test(v.description), `${m.code} ${v.nom}`);
    }
  });

  it('le texte de T14 suit le registre H9 ; chaque gabarit a un texte non vide', () => {
    // Le texte de T14 a reçu l'apostrophe typographique du registre ; T18 à T22 sont inchangés ; la concordance au caractère près est prouvée hors dépôt
    // par l'aller-retour gabarits → JSON → final/valider_h10.py (rapport de la tranche 3a). Réécrit le 2026-11-23 (Simon) : « disponible dans votre espace
    // client », plus aucune pièce jointe annoncée.
    const t14 = bloc(lireMd('client-facture.fr.md'));
    assert.ok(t14.includes('d’informations complémentaires') && !t14.includes("d'informations"));
    assert.ok(t14.includes('disponible dans votre espace client') && !t14.includes('pièce jointe'));
    for (const m of MODELES_CATALOGUE) assert.ok(bloc(lireMd(m.fichier)).length > 40, m.code);
  });
});

describe('gabarits : rendu sur variables d\'exemple', () => {
  it('chaque gabarit nouveau se rend sur ses variables d\'exemple (aperçu) ; les valeurs à renseigner y sont montrées, nommées dans aRenseigner', () => {
    let avecMarqueur = 0;
    for (const code of CODES_NOUVEAUX) {
      const md = lireMd(fichierDuModele(code));
      const r = rendreExemple(code, md);
      assert.equal(r.code, code);
      const declares = marqueursDeclares(code);
      assert.deepEqual([...(r.aRenseigner ?? [])].sort(), [...declares].sort(), code);
      for (const n of declares) assert.ok(r.corps.includes(montrerMarqueur(n)) || (r.objet ?? '').includes(montrerMarqueur(n)), `${code} ${n}`);
      assert.ok(!/\{|\}/.test(r.corps), code);
      if (declares.length > 0) avecMarqueur += 1;
      // Toutes les variables d'exemple respectent les formats du parseur (montants, liens, n°).
      for (const v of VARIABLES_PERMISES[code]) assert.ok(typeof EXEMPLE_NOUVEAU[v] === 'string', `${code} ${v}`);
    }
    assert.equal(avecMarqueur, 11); // REPONSES-BROWX-1215 : T81 n'a plus de valeur du texte (tailles_suivantes retirée, fil 3 des réponses validées par Brow.X)
  });
});

describe('marqueur {A_RENSEIGNER:nom} (H10)', () => {
  const codeMarque = MODELES_CATALOGUE.find((m) => m.nomRegistre === 'LIVRAISON_ZONE_OUI')!.code as CodeNouveau;
  const md = lireMd(fichierDuModele(codeMarque));

  it('à l\'envoi, un gabarit qui garde un marqueur ne se rend jamais : valeur_a_renseigner, avec le nom (avant toute autre vérification)', () => {
    assert.throws(() => rendreNouveauDe(codeMarque, md, { prenom: 'Camille' }), erreur('valeur_a_renseigner', ['zone_livree']));
    // Variable manquante en plus : le marqueur est dit d'abord.
    assert.throws(() => rendreNouveauDe(codeMarque, md.replace('Oui, nous', 'Oui {numero_commande}, nous'), {}), erreur('valeur_a_renseigner', ['zone_livree']));
    // Un message du routeur dont le texte porterait un marqueur (version en base forgée) : refusé de même, jamais envoyé.
    const t21 = lireMd(fichierDuModele('T21')).replace('notre e-shop', '{A_RENSEIGNER:nom_boutique}');
    assert.throws(() => rendreMessageDe('T21', t21, { prenom: 'Camille' }), erreur('valeur_a_renseigner', ['nom_boutique']));
  });

  it('le même modèle s\'enregistre (validerModele l\'accepte) ; rempli, il se rend à l\'envoi', () => {
    assert.equal(validerModele(codeMarque, md), md);
    const rempli = remplacer(md, { zone_livree: 'en Belgique' });
    assert.equal(validerModele(codeMarque, rempli), rempli);
    const r = rendreNouveauDe(codeMarque, rempli, { prenom: 'Camille' });
    assert.match(r.corps, /^Bonjour Camille,\n\nOui, nous livrons en Belgique\./);
    assert.equal(r.objet, null);
  });

  it('un marqueur non déclaré pour le code est refusé à l\'enregistrement (marqueur_inconnu) ; un code sans valeur déclarée n\'en accepte aucun', () => {
    assert.throws(() => validerModele(codeMarque, md.replace('Un numéro de suivi', '{A_RENSEIGNER:autre_chose} Un numéro de suivi')), erreur('marqueur_inconnu', ['autre_chose']));
    const t21 = lireMd(fichierDuModele('T21')).replace('notre e-shop', '{A_RENSEIGNER:nom_boutique}');
    assert.throws(() => validerModele('T21', t21), erreur('marqueur_inconnu', ['nom_boutique']));
  });

  it('la valeur saisie passe les gardes du parseur comme le reste du texte : accolade ou donnée personnelle refusées', () => {
    assert.throws(() => validerModele(codeMarque, remplacer(md, { zone_livree: 'en {Belgique}' })), erreur('modele_illisible'));
    assert.throws(() => validerModele(codeMarque, remplacer(md, { zone_livree: 'en Belgique, appelez le 06 12 34 56 78' })), erreur('donnee_personnelle'));
  });

  it('formats des variables nouvelles : montant « n,nn € », lien https, n° de renvoi', () => {
    const code = MODELES_CATALOGUE.find((m) => m.nomRegistre === 'PRODUIT_ENDOMMAGE_REMBOURSE')!.code as CodeNouveau;
    const m = lireMd(fichierDuModele(code));
    assert.ok(rendreNouveauDe(code, m, { prenom: 'A', numero_commande: '#10001', montant_rembourse: '12,90 €' }).corps.includes('12,90 €'));
    assert.throws(() => rendreNouveauDe(code, m, { prenom: 'A', numero_commande: '#10001', montant_rembourse: '12.90 EUR' }), erreur('variable_invalide', ['montant_rembourse']));
    const bord = MODELES_CATALOGUE.find((x) => x.nomRegistre === 'ERREUR_PRODUIT_BORDEREAU')!.code as CodeNouveau;
    assert.throws(() => rendreNouveauDe(bord, lireMd(fichierDuModele(bord)), { prenom: 'A', lien_bordereau: 'http://exemple.invalid/x' }), erreur('variable_invalide', ['lien_bordereau']));
  });

  it('tickets F6 et F7 : objet obligatoire, sans signature ; F6 se rend avec order_number', () => {
    const r = rendreNouveauDe('F6', lireMd(fichierDuModele('F6')), { order_number: '10001' });
    assert.equal(r.objet, '10001 - Annulation de commande');
    assert.match(r.corps, /^Commande : 10001$/m);
    assert.throws(() => rendreNouveauDe('F6', lireMd(fichierDuModele('F6')).replace(/^Objet : .*$/m, ''), { order_number: '10001' }), erreur('modele_illisible'));
  });
});

describe('fichiers de templates/ : un fichier par code, aucun en trop', () => {
  // Sans code (antérieurs à la tranche) : client-colis-non-retire (T17) et les deux textes de résolution du flux 3 (docs/flux-erreur-produit.md).
  // F9-TICKET-RETOUR-1202 (2026-12-02) : futurlog-ticket-retour.md a désormais son code F9 (action, geste et exécuteur).
  const SANS_CODE = ['client-colis-non-retire.fr.md', 'client-erreur-produit-reexpedition.fr.md', 'client-erreur-produit-resolution.fr.md'];
  it('chaque fichier client-*.fr.md ou futurlog-*.md a un code, sauf les trois textes sans code antérieurs', () => {
    const fichiers = new Set(CODES_MODELE.map(fichierDuModele));
    const md = readdirSync(DOSSIER_MODELES).filter((f) => f.endsWith('.md'));
    assert.equal(md.length, 153); // REPONSES-TYPES-1223 (2026-12-23) : cinq de plus (T190 à T194) ; SUIVI-SANS-LIEN-1202 (2026-12-02) : quatre de plus (T184 à T187) ; ARTICLE-MANQUANT-SANS-NUMERO-1202 (2026-12-02) : un de plus (T183) ; MODELES-MANQUANTS-1202 (2026-12-02) : quatre de plus (T180 à T182, F9 sans code) ; FACTURE-1201 (2026-12-01) : un de plus (T170) ; NEGO-1201 (2026-12-01) : six de plus (T160 à T165) ; relances Futurlog (2026-11-30) : futurlog-ticket-reclamation-relance (F8) ; SUIVI-LIVRE-1126 (2026-11-26) : client-colis-indique-livre (T150) ; signalements (2026-11-24) : quatre de plus ; 94, puis onze fichiers des flux manquants, puis neuf des questions produit et sept de l'argent (2026-11-23)
    for (const f of md) if (!SANS_CODE.includes(f)) assert.ok(fichiers.has(f), f);
  });
});

// Revue adverse de la tranche 3a : trou laissé par une valeur effacée, contenu d'un texte de l'équipe (H11 : l'enregistrement vaut validation), fragments
// de marqueur, garde d'aperçu des tickets et marqueur dans l'objet.
describe('revue de la tranche 3a : gardes du contenu enregistré', () => {
  const md = (c: string): string => lireMd(fichierDuModele(c as never));
  it('valeur effacée sans valeur : nommée ; remplie, ou sa ligne retirée en entier : rien à refuser', () => {
    const t33 = md('T33');
    assert.deepEqual(valeursEffacees('T33', t33, t33.replace('{A_RENSEIGNER:zone_livree}', '')), ['zone_livree'], '« Oui, nous livrons . »');
    assert.deepEqual(valeursEffacees('T33', t33, t33.replace(' {A_RENSEIGNER:zone_livree}', '')), ['zone_livree'], '« Oui, nous livrons. »');
    assert.deepEqual(valeursEffacees('T33', t33, t33.replace('{A_RENSEIGNER:zone_livree}', 'en Belgique')), []);
    assert.deepEqual(valeursEffacees('T33', t33, t33.replace('Oui, nous livrons {A_RENSEIGNER:zone_livree}.\n', '')), []);
    const t34 = md('T34');
    assert.deepEqual(valeursEffacees('T34', t34, t34.replace('{A_RENSEIGNER:lien_formation}', '')), ['lien_formation']);
    const t37 = md('T37');
    assert.deepEqual(valeursEffacees('T37', t37, t37.replace('{A_RENSEIGNER:organisme_formation}', '').replace('{A_RENSEIGNER:lien_organisme_formation}', 'https://exemple.invalid/o')), ['organisme_formation'], 'l\'autre marqueur rempli sur la même ligne');
    // Les marqueurs cités dans la documentation du .md ne comptent pas (texte envoyé seul).
    assert.deepEqual(valeursEffacees('T33', t33, t33.replace('- `{A_RENSEIGNER:zone_livree}` (texte)', '- (texte)')), []);
  });
  it('lien hors https, balise HTML, date de livraison promise : refusés à l\'enregistrement ; tous les gabarits du dépôt passent', () => {
    const t1 = md('T1');
    const avec = (ligne: string) => t1.replace('L’équipe Brow.X Professionnel ✨', `${ligne}\nL’équipe Brow.X Professionnel ✨`);
    for (const [ligne, code] of [
      ['Voir http://exemple.invalid/x', 'lien_non_https'], ['Voir www.exemple.invalid', 'lien_non_https'], ['Voir javascript:alert(1)', 'lien_non_https'],
      ['<b>Voir</b>', 'balise_html'], ['<a href="https://exemple.invalid">ici</a>', 'balise_html'],
      ['Votre colis sera livré demain, garanti.', 'date_promise'], ['Vous le recevrez sous 48 h.', 'date_promise'], ['Il arrivera avant le 3 décembre.', 'date_promise'],
    ] as const) assert.throws(() => validerModele('T1', avec(ligne)), erreur(code), ligne);
    for (const ligne of ['Voir https://exemple.invalid/x', 'Le délai de livraison estimé est de 5 à 10 jours ouvrés.']) assert.equal(validerModele('T1', avec(ligne)), avec(ligne), ligne);
    for (const c of CODES_MODELE) assert.doesNotThrow(() => validerModele(c, md(c)), c);
  });
  it('fragment de marqueur (sans accolades, accolades pleine chasse, texte d\'aperçu recopié) : refusé à l\'enregistrement et à l\'envoi', () => {
    const t34 = md('T34');
    for (const f of ['A_RENSEIGNER:lien_formation', '\uFF5BA_RENSEIGNER:lien_formation\uFF5D', montrerMarqueur('lien_formation')]) {
      const avec = t34.replace('{A_RENSEIGNER:lien_formation}', f);
      assert.throws(() => validerModele('T34', avec), erreur('valeur_a_renseigner', ['fragment']), f);
      assert.throws(() => rendreNouveauDe('T34', avec, EXEMPLE_NOUVEAU), erreur('valeur_a_renseigner', ['fragment']), f);
    }
  });
  it('ticket F2 portant un marqueur : jamais rendu à l\'envoi (valeur_a_renseigner) ; un marqueur placé dans l\'objet seul est vu (F6)', () => {
    const f2 = md('F2').replace(/^(```[^\n]*\n)/m, '$1{A_RENSEIGNER:essai}\n');
    assert.ok(f2.includes('{A_RENSEIGNER:essai}'));
    assert.throws(() => rendreTicketDe('F2', f2, { numero_commande: '#10001', sku: 'S', quantite: '1', produit_et_quantite_commandes: 'a', produit_et_quantite_recus: 'b', message_client: 'm' }), erreur('valeur_a_renseigner', ['essai']));
    const f6 = md('F6').replace('Objet : `{order_number}', 'Objet : `{A_RENSEIGNER:essai} {order_number}');
    assert.ok(f6 !== md('F6'));
    assert.deepEqual(marqueursDe(texteEnvoye('F6', f6)), ['essai']);
    assert.throws(() => validerModele('F6', f6), erreur('marqueur_inconnu', ['essai']));
  });
});

// Revue de la tranche 3a : garanties du validateur hors dépôt (valider_h10.py) reprises ici, sur les données du catalogue.
describe('catalogue H10 : statuts et attentes (garanties du registre)', () => {
  const bloquante = (m: (typeof MODELES_CATALOGUE)[number]): boolean => m.valeurs.some((v) => v.emplacement === 'texte' || v.emplacement === 'condition' || v.emplacement === 'piece_jointe');
  it('« prêt, valeur à renseigner » si et seulement si une valeur bloquante et aucun manque ; aucune valeur bloquante dans un modèle actif en ombre ou au feu vert', () => {
    for (const m of MODELES_CATALOGUE) {
      assert.equal(m.statut === 'pret_valeur_a_renseigner', bloquante(m) && m.manques.length === 0, m.code);
      if (m.statut === 'actif_ombre' || m.statut === 'feu_vert') assert.equal(bloquante(m), false, m.code);
    }
  });
  it('H10 c : un modèle qui attend Futurlog ne prévoit aucune relance à échéance (ni J+n, ni « relance au », ni jour ouvré compté)', () => {
    const futurlog = MODELES_CATALOGUE.filter((m) => m.attenteDe === 'futurlog');
    assert.ok(futurlog.length > 0);
    for (const m of futurlog) assert.doesNotMatch(lireMd(m.fichier), /J\+\d|relance au \d|\de jour ouvré/i, m.code);
  });
  // Lot B (h12/auto-futurlog.md D-F10) : T48 (renvoi expédié) règle la réclamation : la conversation n'attend plus rien, ni événement ni Futurlog.
  it('T48 : étape close, attente aucune (jamais une attente d’événement sans fin)', () => {
    const t48 = MODELES_CATALOGUE.find((m) => m.code === 'T48')!;
    assert.deepEqual([t48.etapeApres, t48.attenteDe], ['close', 'aucune']);
  });
  // Décision de Brow.X du 2026-11-30 (remplace H10 c et la suite H10C-RELANCES-F4-F5) : les relances F4, F5 et F8 (hors catalogue) partent du service, tous les
  // 4 jours calendaires réglables ; leur note dit le réglage et la décision, aucune ne compte de jours ouvrés ni ne promet de date à la cliente.
  it('2026-11-30 : les relances F4, F5 et F8 disent la cadence réglable et la décision, sans jour ouvré ni « à la demande d’une personne »', () => {
    for (const f of ['futurlog-erreur-preparation-relance.md', 'futurlog-livre-non-recu-relance.md', 'futurlog-ticket-reclamation-relance.md']) {
      const md = lireMd(f);
      assert.doesNotMatch(md, /J\+\d|relance au \d|\de jour ouvré|\d+ jours? ouvrés?/i, f);
      assert.doesNotMatch(md, /seulement à la demande d’une personne/, f);
      assert.match(md, /2026-11-30/, f);
      assert.match(md, /delai_relance_futurlog_jours/, f);
      assert.match(md, /ReplySupportRequest/, f);
    }
  });
});
