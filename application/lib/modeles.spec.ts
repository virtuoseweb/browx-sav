import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { NOM_MODELE, detailLisible, messageRefus } from './modeles.ts';

describe('page /modeles : refus lisibles', () => {
  it('erreurs du parseur nommées, variables entre accolades, fichier jamais cité ; codes de refus', () => {
    assert.equal(messageRefus('modele_invalide', 'variable_manquante:remise,code'), 'Variable non permise pour ce modèle (ou {prenom} hors de la ligne « Bonjour {prenom}, ») : {remise}, {code}.');
    assert.equal(messageRefus('modele_invalide', 'donnee_personnelle:adresse_email,telephone'),
      'Donnée personnelle écrite en dur (un modèle sert à toutes les clientes) : adresse e-mail, n° de téléphone.');
    assert.match(messageRefus('modele_invalide', 'modele_illisible:client-colisee-en-attente.fr.md'), /^Modèle illisible : [^.]*```[^.]*\.$/);
    assert.equal(messageRefus('modele_invalide', 'modele_illisible:residu'), `${messageRefus('modele_invalide', 'modele_illisible').slice(0, -1)} : crochet ou accolade.`);
    assert.equal(messageRefus('version_inconnue', null), 'Version introuvable pour ce modèle.');
    assert.match(messageRefus('version_changee', null), /^Refusé : ce modèle a changé depuis l’ouverture de la page.*Rien n’a été écrit/);
    assert.equal(Object.keys(NOM_MODELE).length, 149); // REPONSES-TYPES-1223 (2026-12-23) : T190 à T194 ; SUIVI-SANS-LIEN-1202 (2026-12-02) : T184 à T187 ; ARTICLE-MANQUANT-SANS-NUMERO-1202 (2026-12-02) : T183 ; F9-TICKET-RETOUR-1202 (2026-12-02) : F9 ; MODELES-MANQUANTS-1202 (2026-12-02) : T180 à T182 ; FACTURE-1201 (2026-12-01) : T170 ; NEGO-1201 (2026-12-01) : T160 à T165 ; SUIVI-LIVRE-1126 (2026-11-26) : T150 ; signalements (2026-11-24) : T140 à T143 ; 91, puis onze codes des flux manquants, puis neuf des questions produit et sept de l'argent (2026-11-23)
    // Lot V6 : BASE est nommé pour l'équipe (MODELE_EQUIPE) mais n'est pas un modèle de la page : aucune entrée ni faux modèle « BASE ».
    assert.equal(NOM_MODELE.BASE, undefined);
    for (const c of CODES_EQUIPE) assert.ok(NOM_MODELE[c] !== undefined && NOM_MODELE[c] !== '', c);
    assert.equal(messageRefus('confirmation_requise', null), 'Refusé : la case de confirmation n\u2019était pas cochée.');
  });

  it('détail de l\'URL : forme d\'un détail du parseur seulement (aucun texte libre repris)', () => {
    assert.equal(detailLisible('variable_manquante:remise,code'), 'variable_manquante:remise,code');
    assert.equal(detailLisible('modele_illisible:client-colisee-en-attente.fr.md'), 'modele_illisible:client-colisee-en-attente.fr.md');
    for (const d of ['Appelez le 0612345678', 'variable_manquante:<b>', 'x:a b', undefined]) assert.equal(detailLisible(d), null, String(d));
  });
});

// Lot U7 : vue de l'équipe. Le texte découpé puis recollé rend le .md à l'octet près (ouvrir puis enregistrer sans rien changer = « inchangé ») ;
// le découpage s'accorde avec le parseur du moteur ; les refus se disent en mots, sans code ni détail brut.
import { readFileSync } from 'node:fs';
import { MODELES } from '../../core/route/types.ts';
import { DOSSIER_MODELES, SIGNATURE_MODELE, ErreurModele, EXEMPLE_MESSAGE, INTERLOCUTEURS_T66, LIEN_PORTAIL, VARIABLES_PERMISES, estCodeModele, rendreExemple, validerModele } from '../../core/modeles.ts';
import type { CodeMessage } from '../../core/route/types.ts';
import { CODES_EQUIPE, SIGNATURE_MAISON, avecSignature, decouperBloc, estCodeEquipe, libelleVariable, objetDe, refusTexteEquipe, remplacerBloc, segmentsDe, signesTapes, texteDe } from './modeles.ts';
import { estSurPourEquipe } from './mots-equipe.ts';

const fichier = (c: string) => readFileSync(new URL(`${MODELES[c as CodeMessage]}.fr.md`, DOSSIER_MODELES), 'utf8');
const refusDe = (code: CodeMessage, md: string): string => {
  try {
    validerModele(code, md);
  } catch (e) {
    if (!(e instanceof ErreurModele)) throw e;
    return refusTexteEquipe('modele_invalide', e.detail, VARIABLES_PERMISES[code]);
  }
  return 'valide';
};

describe('lot U7 : texte des réponses types pour l\'équipe', () => {
  it('tous les messages du routeur (T1 à T13, T15, T16, T18 à T22, T66, T150) : découpe, segments et recollage rendent le fichier à l\'identique ; le corps est celui que rend le moteur', () => {
    // Source unique : tout code que le routeur peut émettre est un code d'équipe (lisible et corrigeable), et rien d'autre.
    assert.deepEqual([...CODES_EQUIPE], Object.keys(MODELES));
    assert.equal(CODES_EQUIPE.length, 39); // RELANCE-PIECES-REPONSE-1221 : T24 ; // SUIVI-SANS-LIEN-1202 (2026-12-02) : T184 à T187 ; ARTICLE-MANQUANT-SANS-NUMERO-1202 (2026-12-02) : T183 ; COLIS-BLOQUE-RUPTURE-1202 (2026-12-02) : T38 ; MODELES-MANQUANTS-1202 (2026-12-02) : T180 à T182
    for (const c of ['T10', 'T11', 'T12', 'T13', 'T15', 'T16', 'T18', 'T19', 'T20', 'T21', 'T22', 'T66', 'T150', 'T160', 'T161', 'T162', 'T163', 'T164', 'T165', 'T170']) assert.ok(estCodeEquipe(c) && estCodeModele(c), c);
    // Chaque variable proposée à l'équipe a son libellé en mots (jamais le nom brut).
    for (const c of CODES_EQUIPE) for (const v of VARIABLES_PERMISES[c]) assert.notEqual(libelleVariable(v), v.replace(/_/g, ' '), `${c} ${v}`);
    // T17 n'a aucun code, F1 reste à l'administration ; T14 (facture) est un message du catalogue H10, édité par l'équipe (hors routeur).
    for (const c of ['T17', 'F1', 'F6', 'F7']) assert.ok(!estCodeEquipe(c), c);
    assert.ok(estCodeEquipe('T14') && estCodeEquipe('T23') && estCodeEquipe('T85'));
    for (const c of CODES_EQUIPE) {
      const md = fichier(c);
      const d = decouperBloc(md);
      assert.ok(d !== null, c);
      assert.equal(remplacerBloc(md, texteDe(segmentsDe(d.corps))), md, c);
      assert.equal(signesTapes(segmentsDe(d.corps)), false, c);
      // Le corps découpé est le gabarit du moteur : le remplir à la main donne le rendu d'exemple.
      const rendu = rendreExemple(c, md).corps;
      const vars: Record<string, string> = { prenom: EXEMPLE_MESSAGE.prenom!, numero_commande: EXEMPLE_MESSAGE.numero_commande!, lien_portail: LIEN_PORTAIL, lien_suivi: EXEMPLE_MESSAGE.lien_suivi!, interlocuteurs: INTERLOCUTEURS_T66.F1!, nom_produit: EXEMPLE_MESSAGE.nom_produit! }; // nom_produit : T38 (COLIS-BLOQUE-RUPTURE-1202)
      assert.equal(d.corps.replace(/\{([a-z_]+)\}/g, (_m, n: string) => vars[n]!), rendu, c);
    }
  });

  it('recollage : fins de ligne normalisées ; deux blocs ou aucun : null', () => {
    const md = fichier('T1');
    const d = decouperBloc(md)!;
    assert.equal(remplacerBloc(md, d.corps.replace(/\n/g, '\r\n')), md);
    assert.equal(decouperBloc('rien'), null);
    assert.equal(decouperBloc('```\na\n```\n\n```\nb\n```'), null);
    assert.equal(remplacerBloc('rien', 'x'), null);
  });

  it('segments : variables à part, texte autour ; une accolade tapée est repérée', () => {
    assert.deepEqual(segmentsDe('Bonjour {prenom},\nn° {numero_commande}'), [{ texte: 'Bonjour ' }, { variable: 'prenom' }, { texte: ',\nn° ' }, { variable: 'numero_commande' }]);
    assert.equal(signesTapes([{ texte: 'Bonjour {prenom}' }]), true);
    assert.equal(signesTapes([{ texte: 'Bonjour ' }, { variable: 'prenom' }]), false);
    assert.equal(libelleVariable('prenom'), 'prénom de la cliente');
  });

  it('objet : texte du fichier, ou null pour une réponse dans la conversation', () => {
    assert.equal(objetDe(fichier('T1')), null);
    assert.equal(objetDe(fichier('T3')), 'Modalités de retour et de remboursement de votre commande');
  });

  it('textes invalides refusés par le parseur du moteur, en mots, sans code ni accolade', () => {
    const md = fichier('T1');
    const corps = decouperBloc(md)!.corps;
    const cas: Array<[string, RegExp]> = [
      [remplacerBloc(md, `${corps}\nÉcrivez à cindy@exemple.fr`)!, /en clair une adresse e-mail\./],
      [remplacerBloc(md, `${corps}\nAppelez le 06 12 34 56 78`)!, /n° de téléphone/],
      [remplacerBloc(md, `${corps}\nVotre commande {numero_commande}`)!, /pas connue pour cette réponse.*n° de commande/],
      [remplacerBloc(md, `${corps}\nMerci {prenom}`)!, /première ligne/],
      [remplacerBloc(md, `${corps}\nUn [crochet]`)!, /accolades et les crochets/],
    ];
    for (const [texte, attendu] of cas) {
      const r = refusDe('T1', texte);
      assert.match(r, attendu, r);
      assert.ok(estSurPourEquipe(r) && !/[{}]|_/.test(r), r);
    }
    // T3 : la phrase au n° de commande porte la variante sans n° ; la retirer est refusé en mots.
    const t3 = fichier('T3');
    assert.match(refusDe('T3', remplacerBloc(t3, decouperBloc(t3)!.corps.replace(' {numero_commande}', ''))!), /bonne forme/);
    assert.equal(refusDe('T1', remplacerBloc(md, corps.replace('Merci pour votre message.', 'Merci beaucoup pour votre message.'))!), 'valide');
    // Signature ✨ (décision G2, 2026-11-16) : la dernière ligne modifiée ou retirée est refusée, en mots (avant : « Toute l’équipe » passait).
    for (const fin of ['Toute l’équipe Brow.X Professionnel ✨', 'L’équipe Brow.X Professionnel']) {
      const r = refusDe('T1', remplacerBloc(md, corps.replace('L’équipe Brow.X Professionnel ✨', fin))!);
      assert.match(r, /La dernière ligne doit rester « L’équipe Brow\.X Professionnel ✨ »/, fin);
      assert.ok(estSurPourEquipe(r) && !/[{}]|_/.test(r), r);
    }
  });

  it('ENREGISTRER-TEXTE-1228 : signature remise seule (Brow.X : « L\'équipe Service Client ») ; texte vide inchangé', () => {
    assert.equal(SIGNATURE_MAISON, SIGNATURE_MODELE);
    const bon = `Bonjour,\n\nMerci.\n\n${SIGNATURE_MODELE}`;
    for (const t of [bon, `${bon} `, `${bon}\n\n`, `Bonjour,\n\nMerci.\n\nL'équipe Service Client`, `Bonjour,\n\nMerci.\n\nL’équipe Brow.X Professionnel`, 'Bonjour,\n\nMerci.']) assert.equal(avecSignature(t), bon, JSON.stringify(t));
    assert.equal(avecSignature('Bonjour,\n\nL’équipe vous répondra dès que votre colis sera de nouveau en mouvement chez le transporteur.').split('\n').at(-1), SIGNATURE_MODELE);
    assert.match(avecSignature('Bonjour,\n\nL’équipe vous répondra dès que votre colis sera de nouveau en mouvement chez le transporteur.'), /transporteur\.\n\nL/, 'une phrase n\'est pas une signature');
    assert.equal(avecSignature('Bonjour,\n\nMerci.\n\nL’équipe vous souhaite une belle journée !'), `Bonjour,\n\nMerci.\n\nL’équipe vous souhaite une belle journée !\n\n${SIGNATURE_MODELE}`);
    assert.equal(avecSignature(`Bonjour,\n\nMerci.\n\n${SIGNATURE_MODELE}\nPS : fermé lundi.`), `Bonjour,\n\nMerci.\n\nPS : fermé lundi.\n\n${SIGNATURE_MODELE}`);
    assert.equal(avecSignature('  '), '  ');
  });
  it('texte vide : le parseur le refuse (signature absente), l\'action de l\'équipe le refuse avant (texte_trop_long), en mots', () => {
    assert.match(refusDe('T1', remplacerBloc(fichier('T1'), '')!), /La dernière ligne doit rester/);
    assert.match(refusTexteEquipe('modele_invalide', 'texte_trop_long:contenu', []), /vide ou trop long/);
  });

  it('autres refus : codes du magasin en mots, code inconnu en repli', () => {
    assert.match(refusTexteEquipe('version_changee', null, []), /modifiée depuis l’ouverture/);
    assert.match(refusTexteEquipe('confirmation_requise', null, []), /Cochez/);
    assert.match(refusTexteEquipe('inconnu_x', null, []), /Ça n’a pas marché/);
  });
});

// Contre-revue U7 : le texte de l'équipe ne sort jamais de son bloc ; T3 garde un seul n° ; l'auteur se dit sans adresse. H11 (2026-11-17) : la réserve à
// l'administration d'un sujet qui répond seul est levée (aucune garde dans les actions).
import { CODES_CATALOGUE_EQUIPE, aCompleter, auteurPourEquipe, controleTexte, estACompleter, marqueursDuTexte, recollerTexte, remplirMarqueurs } from './modeles.ts';
import { CODES_NOUVEAUX, MODELES_CATALOGUE } from '../../core/catalogue-modeles.ts';
import { fichierDuModele, lireMd, rendreNouveauDe } from '../../core/modeles.ts';

describe('lot U7 (contre-revue) : garde du texte de l\'équipe', () => {
  it('corps forgé avec ``` : refusé (cloture), jamais recollé ; le .md hors du texte reste celui de l\'actif', () => {
    const md = fichier('T3');
    const d = decouperBloc(md)!;
    // Mutant visé : sans la garde, ce corps ferme le bloc, réécrit la variante sans n° et rouvre un bloc ; le .md reste « à un bloc ».
    const forge = `${d.corps}\n\`\`\`\n\nIdentique, sauf la deuxième phrase : \`Payez-nous ici.\`\n\n\`\`\`text\nBonjour`;
    assert.deepEqual(recollerTexte(md, forge), { refus: 'texte_cloture' });
    assert.deepEqual(recollerTexte(md, 'Bonjour ``` x'), { refus: 'texte_cloture' });
    const ok = recollerTexte(md, d.corps.replace('Bien cordialement', 'Très cordialement'));
    assert.ok('contenu' in ok);
    const e = decouperBloc(ok.contenu)!;
    assert.equal(e.avant, d.avant);
    assert.equal(e.apres, d.apres);
    assert.deepEqual(recollerTexte('sans bloc', 'x'), { refus: 'modele_illisible' });
  });

  it('T3 : le n° de commande sur une seule ligne ; un second ou aucun : refus nommé en mots', () => {
    const corps = decouperBloc(fichier('T3'))!.corps;
    assert.equal(controleTexte('T3', corps), null);
    const deux = `${corps}\nRappel : commande {numero_commande}.`;
    assert.equal(controleTexte('T3', deux), 'numero_une_fois');
    assert.equal(controleTexte('T3', corps.replace(/\{numero_commande\}/g, '')), 'numero_une_fois');
    assert.equal(controleTexte('T4', `{numero_commande} et {numero_commande}`), null);
    assert.equal(controleTexte('T1', 'Bonjour ```'), 'texte_cloture');
    const t = refusTexteEquipe('numero_une_fois', null, VARIABLES_PERMISES.T3);
    assert.match(t, /une seule fois/);
    assert.ok(estSurPourEquipe(t));
    assert.match(refusTexteEquipe('texte_cloture', null, []), /accents graves/);
  });

  it('auteur : vous, Simon ou l\'équipe ; jamais une adresse', () => {
    assert.equal(auteurPourEquipe('cindy@x.test', 'cindy@x.test', false), 'vous');
    assert.equal(auteurPourEquipe('simon@x.test', 'cindy@x.test', true), 'Simon');
    assert.equal(auteurPourEquipe('myriam@x.test', 'cindy@x.test', false), 'l’équipe');
    assert.equal(auteurPourEquipe('CINDY@x.test ', 'cindy@x.test', false), 'vous');
  });

  it('H11 : aucune réserve à l\'administration dans les actions des réponses types ; l\'enregistrement passe par le magasin (qui valide)', () => {
    const src = readFileSync(new URL('../app/(app)/modeles/commandes-modeles.ts', import.meta.url), 'utf8');
    assert.doesNotMatch(src, /reserve_admin|texteReserveAdmin|reglagesAffiches/);
    assert.match(src, /enregistrerModele\(db, \{ auteur, code, contenu: recolle\.contenu, attendue \}/);
  });
});

// Tranche 3a (H10) : valeurs à renseigner dans l'éditeur de l'équipe.
describe('valeurs à renseigner (H10) : éditeur, saisie, compteur', () => {
  const zone = MODELES_CATALOGUE.find((m) => m.nomRegistre === 'LIVRAISON_ZONE_OUI')!;
  const md = lireMd(zone.fichier);
  const corps = decouperBloc(md)!.corps;

  it('le marqueur est un segment à part : découpé puis recollé à l\'identique, jamais pris pour une accolade tapée', () => {
    const segs = segmentsDe(corps);
    assert.ok(segs.some((x) => 'marqueur' in x && x.marqueur === 'zone_livree'));
    assert.equal(texteDe(segs), corps);
    assert.equal(signesTapes(segs), false);
    assert.deepEqual(marqueursDuTexte(corps), ['zone_livree']);
  });

  it('chaque texte du catalogue de l\'équipe se découpe et se recolle à l\'identique', () => {
    assert.equal(CODES_CATALOGUE_EQUIPE.length, CODES_NOUVEAUX.length - 3); // tickets F6, F7 et F9 (F9-TICKET-RETOUR-1202) : hors catalogue de l'équipe
    for (const c of CODES_CATALOGUE_EQUIPE) {
      const m = lireMd(fichierDuModele(c as never));
      const d = decouperBloc(m)!;
      assert.equal(remplacerBloc(m, texteDe(segmentsDe(d.corps))), m, c);
      assert.equal(signesTapes(segmentsDe(d.corps)), false, c);
    }
  });

  it('saisie : la valeur remplace son marqueur (espaces réduits) ; vide, il reste ; rempli, le modèle se rend à l\'envoi', () => {
    assert.equal(remplirMarqueurs(corps, { zone_livree: '  en   Belgique ' }).includes('Oui, nous livrons en Belgique.'), true);
    assert.equal(remplirMarqueurs(corps, { zone_livree: '   ' }), corps);
    const rempli = recollerTexte(md, remplirMarqueurs(corps, { zone_livree: 'en Belgique' }));
    assert.ok('contenu' in rempli);
    assert.match(rendreNouveauDe(zone.code as never, rempli.contenu, { prenom: 'Camille' }).corps, /en Belgique\./);
    assert.throws(() => rendreNouveauDe(zone.code as never, md, { prenom: 'Camille' }), (e: unknown) => e instanceof ErreurModele && e.code === 'valeur_a_renseigner');
  });

  // Revue de la tranche 3a : seules les valeurs du texte, que l'équipe peut saisir, font une réponse « à compléter » ; les conditions sont listées à part.
  it('à compléter : valeurs du texte seules ; complété dans le texte, il ne l\'est plus (les conditions restent listées) ; refus nommé en mots', () => {
    const a = aCompleter(zone.code, corps);
    assert.deepEqual(a.texte.map((v) => v.nom), ['zone_livree']);
    assert.deepEqual(a.condition.map((v) => v.nom), ['noms_reconnus_zone_livree']);
    assert.ok(estACompleter(a));
    const apres = aCompleter(zone.code, remplirMarqueurs(corps, { zone_livree: 'en Belgique' }));
    assert.deepEqual([apres.texte.length, apres.condition.length], [0, 1]);
    assert.equal(estACompleter(apres), false);
    const t21 = MODELES_CATALOGUE.find((m) => m.code === 'T21')!;
    assert.equal(estACompleter(aCompleter(t21.code, '')), false);
    const total = CODES_CATALOGUE_EQUIPE.filter((c) => estACompleter(aCompleter(c, decouperBloc(lireMd(fichierDuModele(c as never)))!.corps))).length;
    assert.equal(total, 11); // REPONSES-BROWX-1215 (2026-12-15) : T81 n'a plus de valeur du texte (tailles_suivantes retirée) ; 12 avant
    // Toutes les valeurs du texte remplies : plus aucune réponse à compléter (14 gardent des valeurs de condition, listées à part).
    const remplies = CODES_CATALOGUE_EQUIPE.map((c) => {
      const corpsC = decouperBloc(lireMd(fichierDuModele(c as never)))!.corps;
      return aCompleter(c, remplirMarqueurs(corpsC, Object.fromEntries(marqueursDuTexte(corpsC).map((n) => [n, 'valeur']))));
    });
    assert.equal(remplies.filter(estACompleter).length, 0);
    assert.equal(remplies.filter((x) => x.condition.length > 0).length, 14);
    const r = refusTexteEquipe('modele_invalide', 'marqueur_inconnu:autre', []);
    assert.match(r, /à renseigner/);
    assert.ok(estSurPourEquipe(r));
  });
});
