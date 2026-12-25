import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  CODES_MESSAGE, CODES_MODELE, CODES_TICKET, DOSSIER_MODELES, EXEMPLE_MESSAGE, ErreurModele, FICHIERS_TICKETS, LIEN_PORTAIL, SIGNATURE_MODELE, VARIABLES_PERMISES, attestationLivreNonRecu, donneesPersonnelles,
  empreinteModele, exemplesDuCode, fichierDuModele, fichierMessage, lireMd, lirePiece, rendreExemple, rendreMessage, rendreMessageDe, rendreTicket, rendreTicketDe,
  validerModele,
} from './modeles.ts';
import { CODES_NOUVEAUX } from './catalogue-modeles.ts';
import { MODELES } from './route/types.ts';
import type { CodeMessage } from './route/types.ts';

// Valeurs fictives seulement.
const md = (fichier: string): string => readFileSync(new URL(fichier, DOSSIER_MODELES), 'utf8');
const bloc = (fichier: string): string => /```[^\n]*\n([\s\S]*?)\n```/.exec(md(fichier))![1]!;
const erreur = (code: string, variables?: string[]) => (e: unknown): boolean => {
  assert.ok(e instanceof ErreurModele, String(e));
  assert.equal(e.code, code);
  if (variables) assert.deepEqual(e.variables, variables);
  return true;
};

describe('modèles clients T1 à T9 (§5.1, C12)', () => {
  it('chaque fichier a un seul bloc de code, rendu au caractère près avec toutes ses variables', () => {
    const codes: CodeMessage[] = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9'];
    for (const code of codes) {
      assert.equal([...md(fichierMessage(code)).matchAll(/^```/gm)].length, 2, code);
      const r = rendreMessage(code, { prenom: 'Camille', numero_commande: '#15400', transporteur: 'CPR_72A', colis: 1 });
      assert.equal(r.fichier, fichierMessage(code));
      const attendu = bloc(r.fichier).replaceAll('{prenom}', 'Camille').replaceAll('{numero_commande}', '#15400').replaceAll('{lien_portail}', LIEN_PORTAIL);
      assert.equal(r.corps, attendu, code);
      assert.doesNotMatch(r.corps, /[{}[\]]/);
    }
  });

  it('T6 sans variable : le corps est le bloc du modèle, objet du modèle', () => {
    const r = rendreMessage('T6', {});
    assert.equal(r.corps, bloc('client-livre-non-recu-numero.fr.md'));
    assert.equal(r.objet, 'Informations nécessaires concernant votre commande – Brow.X Professionnel');
    assert.deepEqual(r.pieces, []);
  });

  it('T1 : objet de réponse dans le fil (null), repli « Bonjour, » sans prénom', () => {
    const avec = rendreMessage('T1', { prenom: 'Camille' });
    assert.equal(avec.objet, null);
    assert.match(avec.corps, /^Bonjour Camille,\n\nMerci pour votre message\./);
    assert.match(rendreMessage('T1', { prenom: null }).corps, /^Bonjour,\n\nMerci pour votre message\./);
    assert.match(rendreMessage('T1', { prenom: '  ' }).corps, /^Bonjour,\n/);
  });

  it('T9 : « Bonjour {prenom} » sans virgule, repli « Bonjour » sans prénom (question 40)', () => {
    assert.match(rendreMessage('T9', { prenom: 'Camille' }).corps, /^Bonjour Camille\nMerci pour votre message !/);
    assert.match(rendreMessage('T9', { prenom: null }).corps, /^Bonjour\nMerci pour votre message !/);
    assert.match(rendreMessage('T9', { prenom: '  ' }).corps, /^Bonjour\nMerci pour votre message !/);
  });

  it('repli sans prénom pour la ligne de salutation de tout modèle, avec ou sans virgule ; « {prenom} » ailleurs reste exigé', () => {
    const codes: CodeMessage[] = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9'];
    for (const code of codes) {
      const r = rendreMessage(code, { prenom: null, numero_commande: '#15400', transporteur: 'CPR_72A', colis: 1 });
      assert.match(r.corps, /^Bonjour,?\n/, code);
      assert.doesNotMatch(r.corps, /\{|Bonjour \n|Bonjour ,/, code);
    }
    const dossier = mkdtempSync(join(tmpdir(), 'modeles-'));
    try {
      cpSync(new URL('./', DOSSIER_MODELES), dossier, { recursive: true });
      const f = join(dossier, fichierMessage('T9'));
      writeFileSync(f, readFileSync(f, 'utf8').replace('Merci pour votre message !', 'Merci {prenom} pour votre message !'));
      assert.throws(() => rendreMessage('T9', { prenom: null }, pathToFileURL(`${dossier}/`)), erreur('variable_manquante', ['prenom']));
    } finally {
      rmSync(dossier, { recursive: true, force: true });
    }
  });

  it('T3 : n° au format #NNNNN, lien du portail constant ; variante sans n° tirée du fichier', () => {
    const r = rendreMessage('T3', { prenom: null, numero_commande: '#15400' });
    assert.match(r.corps, /^Bonjour,\n/);
    assert.match(r.corps, /concernant votre commande #15400\.\n/);
    assert.match(r.corps, /Portail de retour : https:\/\/browxprofessionnel\.com\/pages\/portail-de-retour\n/);
    assert.equal(r.objet, 'Modalités de retour et de remboursement de votre commande');
    const phrase = 'Nous faisons suite à votre demande concernant votre commande.';
    assert.ok(md('client-retractation-retour.fr.md').includes(`\`${phrase}\``));
    const sans = rendreMessage('T3', { prenom: 'Camille', variante: 'sans_numero' });
    assert.match(sans.corps, new RegExp(`\\n${phrase.replaceAll('.', '\\.')}\\n`));
    assert.doesNotMatch(sans.corps, /#|\{/);
    assert.throws(() => rendreMessage('T3', { prenom: 'Camille' }), erreur('variable_manquante', ['numero_commande']));
    assert.throws(() => rendreMessage('T3', { prenom: 'Camille', numero_commande: '15400' }), erreur('variable_invalide', ['numero_commande']));
  });

  it('valeur injectée : une accolade ou un crochet dans un prénom est refusé (C12, aucun résidu)', () => {
    assert.throws(() => rendreMessage('T1', { prenom: 'Cam{ille}' }), erreur('variable_invalide', ['prenom']));
    assert.throws(() => rendreMessage('T1', { prenom: '[Prénom]' }), erreur('variable_invalide', ['prenom']));
  });

  it('T7 : attestation choisie par code transporteur (flux-livre-non-recu.md §5), objet avec le n°', () => {
    const r = rendreMessage('T7', { numero_commande: '#15400', transporteur: 'GLS_DEU', colis: 1 });
    assert.equal(r.objet, 'Réclamation concernant la livraison de votre commande n° #15400');
    assert.match(r.corps, /commande n° #15400, malgré/);
    assert.deepEqual(r.pieces.map((p) => p.nom), ['attestation-non-reception-gls.pdf']);
    assert.deepEqual(rendreMessage('T7', { numero_commande: '#15400', transporteur: 'UPS_STD', colis: 1 }).pieces.map((p) => p.nom),
      ['attestation-non-reception-generique.pdf']);
  });

  it('T7 : DPD, Mondial Relay et plusieurs colis d\'un même transporteur suivent la procédure (réunion Brow.X du 2026-11-30)', () => {
    const attendu: [string, number, string][] = [
      ['DPD_CLA', 1, 'attestation-non-reception-dpd.pdf'], ['DPC_X', 1, 'attestation-non-reception-dpd.pdf'],
      ['MRE_24R', 1, 'attestation-non-reception-generique.pdf'], ['MRE_24R', 3, 'attestation-non-reception-generique.pdf'],
      ['GLS_DEU', 2, 'attestation-non-reception-gls.pdf'], ['UPS_STD', 2, 'attestation-non-reception-generique.pdf'],
    ];
    for (const [t, n, nom] of attendu) {
      assert.equal(attestationLivreNonRecu(t, n).nom, nom, `${t} ${n}`);
      assert.deepEqual(rendreMessage('T7', { numero_commande: '#15400', transporteur: t, colis: n }).pieces.map((p) => p.nom), [nom]);
    }
    // Les empreintes concordent : DPD (formulaire confirmé) et générique (Mondial Relay) se joignent sans pièce altérée.
    for (const t of ['DPD_CLA', 'MRE_24R']) assert.ok(lirePiece(attestationLivreNonRecu(t, 1)).length > 1000, t);
  });

  it('T7 : code inconnu ou absent, aucun colis : aucune pièce, jamais la générique', () => {
    const cas: [string | null, number, string][] = [
      ['ENL_COL', 1, 'transporteur_inconnu'], [null, 1, 'transporteur_inconnu'], [null, 2, 'transporteur_inconnu'], ['ENL_COL', 2, 'transporteur_inconnu'],
      ['UPS_STD', 0, 'colis_multiples'],
    ];
    for (const [t, n, motif] of cas) {
      assert.throws(() => attestationLivreNonRecu(t, n), erreur('piece_refusee', [motif]), String(t));
      assert.throws(() => rendreMessage('T7', { numero_commande: '#15400', transporteur: t, colis: n }), erreur('piece_refusee', [motif]));
    }
    assert.throws(() => rendreMessage('T7', { numero_commande: '#15400' }), erreur('piece_refusee', ['colis_multiples']));
  });

  it('T4 : les deux attestations jointes, non-détention puis non-conformité (réunion Brow.X du 2026-11-30)', () => {
    const r = rendreMessage('T4', { prenom: 'Camille', numero_commande: '#15400' });
    assert.equal(r.objet, 'Suivi de votre commande n°#15400');
    assert.deepEqual(r.pieces.map((p) => [p.nom, p.type]), [
      ['attestation-non-detention-produits.pdf', 'application/pdf'], ['attestation-non-conformite-commande.pdf', 'application/pdf'],
    ]);
    // Empreintes concordantes : lirePiece ne refuse ni l'une ni l'autre, et les deux fichiers diffèrent.
    const [a, b] = r.pieces.map((p) => lirePiece(p));
    assert.ok(a!.length > 1000 && b!.length > 1000);
    assert.notDeepEqual(a, b);
    assert.match(r.corps, /des deux attestations sur l'honneur/);
    assert.match(r.corps, /non-détention des produits/);
    assert.match(r.corps, /non-conformité de la commande/);
  });

  it('T1 et T2 : le paragraphe du lien de suivi n\'existe qu\'avec un lien (réunion Brow.X du 2026-11-30), placé après le bon paragraphe, sans date promise', () => {
    const lien = 'https://www.chronopost.fr/tracking-no-cms/suivi-page?listeNumerosLT=SUIVI0001';
    const phrase = `Vous pouvez suivre son évolution ici : ${lien}.`;
    for (const [code, ancre] of [['T1', 'Votre commande a été colisée'], ['T2', 'En attendant']] as const) {
      const sans = rendreMessage(code, { prenom: 'Camille', numero_commande: '#15400' });
      const avec = rendreMessage(code, { prenom: 'Camille', numero_commande: '#15400', lien_suivi: lien });
      assert.ok(!sans.corps.includes('Vous pouvez suivre'), `${code} sans lien`);
      assert.ok(!/https?:\/\//.test(sans.corps), `${code} sans lien : aucun lien`);
      for (const vide of [null, '', '   ']) assert.equal(rendreMessage(code, { prenom: 'Camille', numero_commande: '#15400', lien_suivi: vide }).corps, sans.corps, `${code} lien vide`);
      assert.ok(avec.corps.includes(phrase), `${code} avec lien`);
      const paragraphes = avec.corps.split('\n\n');
      const i = paragraphes.findIndex((p) => p.startsWith(ancre));
      assert.equal(paragraphes[i + 1], phrase, `${code} : après « ${ancre} »`);
      // Hors le paragraphe ajouté, le texte est celui d'avant, au caractère près.
      assert.equal(avec.corps.replace(`\n\n${phrase}`, ''), sans.corps, code);
      assert.doesNotMatch(avec.corps, /\b(demain|aujourd'hui sera|d'ici \d)/i);
    }
    // Un lien au format refusé par le rendu (espace, accolade) n'est jamais inséré.
    assert.throws(() => rendreMessage('T1', { prenom: 'Camille', lien_suivi: 'https://www.chronopost.fr/a b' }), erreur('variable_invalide', ['lien_suivi']));
  });

  it('C13 : une pièce dont l\'empreinte diffère de la valeur enregistrée est refusée', () => {
    const p = rendreMessage('T7', { numero_commande: '#15400', transporteur: 'CPR_72A', colis: 1 }).pieces[0]!;
    assert.ok(lirePiece(p).length > 1000);
    const dossier = mkdtempSync(join(tmpdir(), 'modeles-'));
    try {
      cpSync(new URL('./', DOSSIER_MODELES), dossier, { recursive: true });
      writeFileSync(join(dossier, 'pieces-jointes', 'attestation-non-reception-generique.pdf'), 'faux');
      const alteree = rendreMessage('T7', { numero_commande: '#15400', transporteur: 'CPR_72A', colis: 1 }, pathToFileURL(`${dossier}/`)).pieces[0]!;
      assert.throws(() => lirePiece(alteree), erreur('piece_alteree', ['attestation-non-reception-generique.pdf']));
    } finally {
      rmSync(dossier, { recursive: true, force: true });
    }
  });
});

describe('tickets Futurlog F1 à F5', () => {
  it('chaque code a son fichier', () => {
    for (const c of CODES_TICKET) assert.ok(md(FICHIERS_TICKETS[c]).length > 0, c);
  });

  it('F1 : sujet et description du tableau, puis les lignes n° de commande et n° de suivi ; n° sans #', () => {
    const r = rendreTicket('F1', { numero_commande: '#15400', numero_suivi: 'SUIVI123' });
    assert.equal(r.objet, '15400 - Où est le colis ?');
    assert.equal(r.corps, '15400 - Où est le colis ? FAIRE UNE RECLAMATION, merci.\n\nNuméro de commande : 15400\nN° de suivi : SUIVI123');
    assert.throws(() => rendreTicket('F1', { numero_commande: '#15400' }), erreur('variable_manquante', ['numero_suivi']));
  });

  it('F3 : date et signature viennent de l\'humain ; absentes, variable manquante', () => {
    assert.throws(() => rendreTicket('F3', { numero_commande: '#15400', transporteur: 'GLS_DEU', numero_suivi: 'S1' }),
      erreur('variable_manquante', ['date_livraison', 'signature_livraison']));
    const r = rendreTicket('F3', {
      numero_commande: '#15400', transporteur: 'GLS_DEU', numero_suivi: 'S1', date_livraison: '2026-11-03', signature_livraison: 'sans signature',
    });
    assert.equal(r.objet, 'Réclamation livraison – Colis livré non reçu – Commande n° #15400');
    assert.match(r.corps, /\nTransporteur : GLS_DEU\nNuméro de suivi : S1\nDate de livraison indiquée : 2026-11-03\n/);
  });

  it('F4 et F5 (ReplySupportRequest) : pas de champ objet, l\'objet est repris en tête du message', () => {
    const r = rendreTicket('F5', { numero_commande: '#15400', numero_ticket: '987654' });
    assert.equal(r.objet, null);
    assert.match(r.corps, /^Relance – Litige livraison commande n° #15400 – Ticket 987654\n\nBonjour,\n/);
  });

  it('F2 : le message de la cliente est cité tel quel, crochets compris ; Message borné à 10 000 caractères', () => {
    const vars = {
      numero_commande: '#15400', sku: 'LL0000001', produit_et_quantite_commandes: '2 × A', produit_et_quantite_recus: '2 × B', quantite: '2',
    };
    assert.match(rendreTicket('F2', { ...vars, message_client: 'reçu [B] au lieu de {A}' }).corps, /reçu \[B\] au lieu de \{A\}/);
    assert.throws(() => rendreTicket('F2', { ...vars, message_client: 'x'.repeat(10_000) }), erreur('texte_trop_long', ['corps']));
    assert.throws(() => rendreTicket('F2', { ...vars, message_client: 'm', sku: 'L{1}' }), erreur('variable_invalide', ['sku']));
  });
});

describe('contenu fourni (versions en base, lot L5a) : même parseur que le fichier', () => {
  it('le contenu du fichier rendu par rendreMessageDe ou rendreTicketDe donne le même rendu, empreinte du contenu comprise', () => {
    const v = { prenom: 'Camille', numero_commande: '#15400', transporteur: 'CPR_72A', colis: 1 };
    for (const code of ['T1', 'T3', 'T7', 'T9'] as const) {
      const md = lireMd(fichierMessage(code));
      assert.deepEqual(rendreMessageDe(code, md, v), rendreMessage(code, v), code);
      assert.equal(rendreMessage(code, v).empreinteModele, empreinteModele(md));
    }
    const vt = { numero_commande: '#15400', numero_suivi: 'S1', numero_ticket: '987654' };
    for (const code of ['F1', 'F5'] as const) assert.deepEqual(rendreTicketDe(code, lireMd(FICHIERS_TICKETS[code]), vt), rendreTicket(code, vt), code);
  });

  it('un contenu modifié est rendu tel quel, avec sa propre empreinte ; le nom de fichier reste celui du code', () => {
    const md = lireMd(fichierMessage('T1')).replace('Merci pour votre message.', 'Merci beaucoup pour votre message.');
    const r = rendreMessageDe('T1', md, { prenom: 'Camille' });
    assert.match(r.corps, /^Bonjour Camille,\n\nMerci beaucoup pour votre message\./);
    assert.equal(r.fichier, fichierMessage('T1'));
    assert.equal(r.empreinteModele, empreinteModele(md));
    assert.notEqual(r.empreinteModele, rendreMessage('T1', { prenom: 'Camille' }).empreinteModele);
  });

  it('les gardes du parseur valent pour un contenu fourni : bloc absent ou double, résidu, variable inconnue', () => {
    const md = lireMd(fichierMessage('T1'));
    assert.throws(() => rendreMessageDe('T1', md.replaceAll('```', ''), { prenom: 'C' }), erreur('modele_illisible'));
    assert.throws(() => rendreMessageDe('T1', `${md}\n\`\`\`\nautre\n\`\`\`\n`, { prenom: 'C' }), erreur('modele_illisible'));
    assert.throws(() => rendreMessageDe('T1', md.replace('Merci', '[Merci]'), { prenom: 'C' }), erreur('modele_illisible', ['residu']));
    assert.throws(() => rendreMessageDe('T1', md.replace('Merci', '{inconnue} Merci'), { prenom: 'C' }), erreur('variable_manquante', ['inconnue']));
  });

  it('donnée personnelle en dur dans le texte envoyé : refusée (adresse, téléphone, n° de commande), jamais dans les variables', () => {
    const md = lireMd(fichierMessage('T1'));
    const cas: [string, string][] = [
      ['écrivez à cliente@exemple.test', 'adresse_email'], ['appelez le 06 12 34 56 78', 'telephone'], ['appelez le +33 6 12 34 56 78', 'telephone'],
      ['votre commande #15400', 'numero_commande'], ['votre commande 15400', 'numero_commande'],
    ];
    for (const [ajout, nom] of cas) {
      assert.throws(() => rendreMessageDe('T1', md.replace('Merci pour votre message.', `Merci, ${ajout}.`), { prenom: 'C' }), erreur('donnee_personnelle', [nom]), ajout);
    }
    // Objet aussi ; la prose du .md hors du texte envoyé n'est pas jugée (F1 cite « ex. 15356 » dans ses notes).
    const t3 = lireMd(fichierMessage('T3'));
    assert.throws(() => rendreMessageDe('T3', t3.replace('Objet : `Modalités', 'Objet : `Commande #15400 : modalités'), { numero_commande: '#15400' }), erreur('donnee_personnelle', ['numero_commande']));
    assert.match(lireMd(FICHIERS_TICKETS.F1), /15356/);
    assert.ok(rendreTicket('F1', { numero_commande: '#15400', numero_suivi: 'S1' }).corps.length > 0);
    assert.deepEqual(donneesPersonnelles('Belle journée, 14 jours, 5,99 € et 2026'), []);
  });

  it('validerModele : les 145 fichiers actuels passent (signature ✨ comprise, valeurs à renseigner déclarées) ; un contenu invalide, vide ou trop long est refusé ; T3 dans ses deux variantes', () => {
    assert.equal(CODES_MODELE.length, 149); // REPONSES-TYPES-1223 (2026-12-23) : T190 à T194 ; SUIVI-SANS-LIEN-1202 (2026-12-02) : T184 à T187 ; ARTICLE-MANQUANT-SANS-NUMERO-1202 (2026-12-02) : T183 ; F9-TICKET-RETOUR-1202 (2026-12-02) : F9 ; MODELES-MANQUANTS-1202 (2026-12-02) : T180 à T182 ; FACTURE-1201 (2026-12-01) : T170 ; NEGO-1201 (2026-12-01) : T160 à T165 ; relances Futurlog (2026-11-30) : F8 ; SUIVI-LIVRE-1126 (2026-11-26) : T150 ; signalements (2026-11-24) : T140 à T143 ; 91, puis onze codes des flux manquants, puis neuf des questions produit et sept de l'argent (2026-11-23)
    assert.deepEqual([...CODES_MODELE], [...Object.keys(MODELES), ...CODES_TICKET, ...CODES_NOUVEAUX]);
    for (const code of CODES_MODELE) assert.equal(validerModele(code, lireMd(fichierDuModele(code))), lireMd(fichierDuModele(code)), code);
    assert.throws(() => validerModele('T1', ''), erreur('texte_trop_long', ['contenu']));
    assert.throws(() => validerModele('T1', 'x'.repeat(20_001)), erreur('texte_trop_long', ['contenu']));
    assert.throws(() => validerModele('F2', lireMd(FICHIERS_TICKETS.F2).replace('{sku}', '{sku_inconnu}')), erreur('variable_manquante', ['sku_inconnu']));
    // T3 sans la phrase de variante : la variante avec n° passe, la variante sans n° est refusée.
    const t3 = lireMd(fichierMessage('T3')).replace(/^Identique, sauf.*$/m, '');
    assert.ok(rendreExemple('T3', t3).corps.includes('#10001'));
    assert.throws(() => validerModele('T3', t3), erreur('modele_illisible'));
  });
});

describe('validerModele, défauts de revue L5a : prose, variables permises par code, téléphones', () => {
  it('une adresse e-mail ou un téléphone dans la prose du .md (hors du bloc envoyé) est refusé', () => {
    const md = lireMd(fichierMessage('T1'));
    assert.throws(() => validerModele('T1', `Note : cliente marie.dupont@exemple.test\n\n${md}`), erreur('donnee_personnelle', ['adresse_email']));
    assert.throws(() => validerModele('T1', `Note : rappeler le 06 12 34 56 78\n\n${md}`), erreur('donnee_personnelle', ['telephone']));
    // N° de commande dans la prose : non jugé (les fichiers T7, F1, F2 en citent en exemple ; à trancher par Simon).
    assert.equal(validerModele('T1', `Note : exemple 15400\n\n${md}`).length > 0, true);
  });

  it('téléphones français courants refusés dans le texte envoyé ; dates, montants et n° de règle ne déclenchent rien', () => {
    for (const tel of ['+33 (0)6 12 34 56 78', '0033 6 12 34 56 78', '6 12 34 56 78', '+33612345678', '06.12.34.56.78', '06-12-34-56-78']) {
      assert.deepEqual(donneesPersonnelles(`appelez le ${tel} merci`).filter((n) => n === 'telephone'), ['telephone'], tel);
    }
    for (const texte of ['le 2026-11-10 à 14 h', '§10 question 40, R13 d', '5,99 € pour 2 articles', 'sous 14 jours ouvrés, 3 à 5 jours']) {
      assert.deepEqual(donneesPersonnelles(texte).filter((n) => n === 'telephone'), [], texte);
    }
  });

  it('variables permises par code : celles du fichier de référence ; une variable que le moteur ne fournit pas pour ce code est refusée', () => {
    // T6 sert quand le n° manque : {numero_commande} y est refusé ; F2 n'a pas {date_livraison} (variable de F3).
    const t6 = lireMd(fichierMessage('T6')).replace(/^```\n/m, '```\nVotre commande {numero_commande}.\n');
    assert.throws(() => validerModele('T6', t6), erreur('variable_manquante', ['numero_commande']));
    const f2 = lireMd(FICHIERS_TICKETS.F2).replace('{sku}', '{sku} {date_livraison}');
    assert.throws(() => validerModele('F2', f2), erreur('variable_manquante', ['date_livraison']));
    // L'aperçu rend avec les mêmes variables : #10001 n'apparaît pas pour T6.
    assert.doesNotMatch(rendreExemple('T6', lireMd(fichierMessage('T6'))).corps, /#10001/);
  });

  it('exemples affichés : seulement les variables permises du code', () => {
    assert.deepEqual(exemplesDuCode('T6'), [['lien_portail', LIEN_PORTAIL]]);
    assert.deepEqual(exemplesDuCode('T1').map(([n]) => n), ['prenom', 'lien_portail']);
    assert.deepEqual(exemplesDuCode('F1'), [['numero_commande', '#10001'], ['numero_suivi', 'SUIVI-EXEMPLE']]);
    assert.ok(!exemplesDuCode('F2').some(([n]) => n === 'date_livraison'));
  });

  it('un {prenom} hors de la salutation est refusé : le prénom peut toujours manquer (R13 d)', () => {
    const t1 = lireMd(fichierMessage('T1')).replace('Merci pour votre message.', 'Merci {prenom} pour votre message.');
    assert.throws(() => validerModele('T1', t1), erreur('variable_manquante', ['prenom']));
  });
});

// Lot 1 (décisions de Simon du 2026-11-16, docs/propositions-brow-x.md section G) : signature ✨ (G2), pièce de T4 (G5), T13 à T18 déclarés.
describe('lot 1 : signature ✨ des modèles clients (G2)', () => {
  const fichiersClients = readdirSync(DOSSIER_MODELES).filter((f) => /^client-.*\.fr\.md$/.test(f)).sort();
  const derniereLigne = (texte: string): string => texte.split('\n').filter((l) => l.trim() !== '').at(-1) ?? '';

  it('chaque templates/client-*.fr.md finit son bloc par « L’équipe Brow.X Professionnel ✨ » (U+2728 seul, aucun U+FE0F)', () => {
    assert.equal(SIGNATURE_MODELE, 'L’équipe Brow.X Professionnel ✨');
    assert.ok(fichiersClients.length >= 20, `trop peu de fichiers clients (${fichiersClients.length}) : vert creux`);
    for (const f of fichiersClients) {
      assert.equal(derniereLigne(bloc(f)), SIGNATURE_MODELE, f);
      assert.ok(!md(f).includes('️'), `${f} : U+FE0F`);
    }
    // client-question-produit.fr.md garde le « Belle journée à vous ✨ » écrit par Brow.X : deux ✨, permis.
    assert.equal([...bloc('client-question-produit.fr.md').matchAll(/✨/g)].length, 2);
  });

  it('rendu de chaque code de MODELES : corps terminé par « Professionnel ✨ »', () => {
    const codes = Object.keys(MODELES) as CodeMessage[];
    assert.ok(codes.length >= 16, `codes : ${codes.join(',')}`);
    for (const code of codes) assert.ok(rendreMessage(code, code === 'T66' ? { ...EXEMPLE_MESSAGE, variante: 'F1' } : EXEMPLE_MESSAGE).corps.endsWith('Professionnel ✨'), code);
  });

  it('validerModele : un message sans la signature ✨ est refusé (signature_absente) ; un ticket Futurlog n\'exige rien', () => {
    const t2 = lireMd(fichierMessage('T2'));
    assert.equal(validerModele('T2', t2), t2);
    for (const fausse of [SIGNATURE_MODELE.replace(' ✨', ''), `${SIGNATURE_MODELE}️`, SIGNATURE_MODELE.replace('’', '\'')]) {
      assert.throws(() => validerModele('T2', t2.replace(SIGNATURE_MODELE, fausse)), erreur('signature_absente'), fausse);
    }
    // Signature suivie d'une autre ligne : la dernière ligne non vide n'est plus la signature.
    assert.throws(() => validerModele('T2', t2.replace(SIGNATURE_MODELE, `${SIGNATURE_MODELE}\nMerci.`)), erreur('signature_absente'));
    // Bloc absent : modèle illisible, pas signature absente.
    assert.throws(() => validerModele('T2', t2.replaceAll('```', '')), erreur('modele_illisible'));
    for (const code of CODES_TICKET) assert.doesNotThrow(() => validerModele(code, lireMd(FICHIERS_TICKETS[code])), code);
  });
});

describe('lot 1 : pièce jointe de T4 (G5)', () => {
  it('T4 joint l\'attestation de non-détention de Brow.X, empreinte vérifiée, sans auteur dans les métadonnées', () => {
    const r = rendreMessage('T4', { prenom: 'Camille', numero_commande: '#10001' });
    assert.deepEqual(r.pieces.map((p) => p.nom), ['attestation-non-detention-produits.pdf', 'attestation-non-conformite-commande.pdf']);
    const octets = lirePiece(r.pieces[0]!);
    const latin = octets.toString('latin1');
    // « Modèle à valider » (pied de notre attestation de non-conformité) n'est pas cherché dans les octets : le texte des PDF est compressé, la
    // recherche serait verte même sur la mauvaise pièce. C'est le nom de la pièce, ci-dessus, qui l'exclut.
    const auteurs = [...latin.matchAll(/\/Author\s*\(([^)]*)\)/g)].map((m) => m[1]!);
    assert.equal(auteurs.length, 1, 'champ /Author présent (sinon vert creux)');
    assert.ok(auteurs.every((a) => a.trim() === ''), 'auteur vide');
    const createurs = [...latin.matchAll(/<dc:creator>\s*<rdf:Seq>\s*<rdf:li>([^<]*)<\/rdf:li>/g)].map((m) => m[1]!);
    assert.equal(createurs.length, 1, 'dc:creator présent (sinon vert creux)');
    assert.ok(createurs.every((a) => a.trim() === ''), 'créateur XMP vide');
  });

  it('seconde pièce de T4 altérée : refusée (piece_alteree)', () => {
    const dossier = mkdtempSync(join(tmpdir(), 'modeles-'));
    try {
      cpSync(new URL('./', DOSSIER_MODELES), dossier, { recursive: true });
      writeFileSync(join(dossier, 'pieces-jointes', 'attestation-non-conformite-commande.pdf'), 'faux');
      const p = rendreMessage('T4', { prenom: 'Camille', numero_commande: '#10001' }, pathToFileURL(`${dossier}/`)).pieces[1]!;
      assert.throws(() => lirePiece(p), erreur('piece_alteree', ['attestation-non-conformite-commande.pdf']));
    } finally {
      rmSync(dossier, { recursive: true, force: true });
    }
  });

  it('pièce de T4 altérée : refusée (piece_alteree)', () => {
    const dossier = mkdtempSync(join(tmpdir(), 'modeles-'));
    try {
      cpSync(new URL('./', DOSSIER_MODELES), dossier, { recursive: true });
      writeFileSync(join(dossier, 'pieces-jointes', 'attestation-non-detention-produits.pdf'), 'faux');
      const p = rendreMessage('T4', { prenom: 'Camille', numero_commande: '#10001' }, pathToFileURL(`${dossier}/`)).pieces[0]!;
      assert.throws(() => lirePiece(p), erreur('piece_alteree', ['attestation-non-detention-produits.pdf']));
    } finally {
      rmSync(dossier, { recursive: true, force: true });
    }
  });
});

describe('lot 1 : T13, T15, T16, T18 déclarés (jamais émis par le routeur dans ce lot)', () => {
  it('fichiers et variables permises ; T14 (facture) et T17 (colis non retiré) n\'ont aucun code', () => {
    assert.deepEqual(
      (['T13', 'T15', 'T16', 'T18'] as CodeMessage[]).map((c) => [c, MODELES[c], VARIABLES_PERMISES[c]]),
      [
        ['T13', 'client-commande-trop-avancee', ['prenom', 'numero_commande']],
        ['T15', 'client-question-produit', ['prenom']],
        ['T16', 'client-produit-defectueux-photos', ['prenom', 'numero_commande']],
        ['T18', 'client-partenariat-attente', ['prenom']],
      ],
    );
    assert.ok(!Object.hasOwn(MODELES, 'T14') && !Object.hasOwn(MODELES, 'T17'));
    assert.ok(!Object.values(MODELES).includes('client-colis-non-retire'));
    assert.ok(!Object.values(MODELES).includes('client-facture'));
    for (const code of ['T13', 'T15', 'T16', 'T18'] as CodeMessage[]) assert.doesNotThrow(() => validerModele(code, lireMd(fichierMessage(code))), code);
  });

  it('T16 : rendu égal au bloc, variables remplacées ; sans n° de commande, variable manquante', () => {
    const r = rendreMessage('T16' as CodeMessage, { prenom: 'Camille', numero_commande: '#10001' });
    assert.equal(r.corps, bloc('client-produit-defectueux-photos.fr.md').replaceAll('{prenom}', 'Camille').replaceAll('{numero_commande}', '#10001'));
    assert.match(r.corps, /^Bonjour Camille,\n/);
    assert.ok(r.corps.includes('commande n°#10001'));
    assert.equal(r.objet, null);
    assert.deepEqual(r.pieces, []);
    assert.throws(() => rendreMessage('T16' as CodeMessage, { prenom: 'Camille' }), erreur('variable_manquante', ['numero_commande']));
  });

  it('T18 : sans prénom, « Bonjour, » ; aucune date ni engagement', () => {
    const r = rendreMessage('T18' as CodeMessage, { prenom: null });
    assert.equal(r.corps, 'Bonjour,\n\nNous vous remercions pour votre message et pour l’intérêt que vous portez à Brow.X Professionnel.\n\n'
      + 'Nous étudions chaque proposition de partenariat et revenons vers vous si elle correspond à nos projets.\n\nBien cordialement,\n\nL’équipe Brow.X Professionnel ✨');
  });
});

// Lot 12 (2026-11-17) : T19 à T22, brouillons à valider par Brow.X (docs/propositions-brow-x.md, section H).
describe('lot 12 : T19 à T22 déclarés', () => {
  const CODES = ['T19', 'T20', 'T21', 'T22'] as CodeMessage[];
  it('fichiers, variables permises (la signature G2 est contrôlée pour tous les fichiers par le test du lot 1) ; aucun n\'est proposé à l\'IA', () => {
    assert.deepEqual(
      CODES.map((c) => [c, MODELES[c], VARIABLES_PERMISES[c]]),
      [
        ['T19', 'client-delai-livraison', ['prenom', 'numero_commande', 'lien_suivi']],
        ['T20', 'client-info-douane', ['prenom']],
        ['T21', 'client-boutique-physique', ['prenom']],
        ['T22', 'client-commande-sur-le-site', ['prenom']],
      ],
    );
    for (const c of CODES) {
      assert.ok(!CODES_MESSAGE.includes(c), c);
      assert.doesNotThrow(() => validerModele(c, lireMd(fichierMessage(c))), c);
    }
  });
  it('T19 : rendu avec prénom, n° et lien ; sans lien de suivi, variable manquante', () => {
    const r = rendreMessage('T19' as CodeMessage, { prenom: 'Camille', numero_commande: '#10001', lien_suivi: 'https://www.chronopost.fr/tracking-no-cms/suivi-page?listeNumerosLT=EXEMPLE0001' });
    assert.match(r.corps, /^Bonjour Camille,\n/);
    assert.ok(r.corps.includes('#10001') && r.corps.includes('listeNumerosLT=EXEMPLE0001'));
    assert.ok(!/\d{1,2} (?:janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre)|demain|sous \d/i.test(r.corps), 'aucune date promise');
    assert.throws(() => rendreMessage('T19' as CodeMessage, { prenom: 'Camille', numero_commande: '#10001' }), erreur('variable_manquante', ['lien_suivi']));
  });
  it('T20, T21, T22 : sans prénom, « Bonjour, » ; texte égal au bloc du fichier', () => {
    for (const c of ['T20', 'T21', 'T22'] as CodeMessage[]) {
      const r = rendreMessage(c, { prenom: null });
      assert.equal(r.corps, bloc(`${MODELES[c]}.fr.md`).replaceAll('Bonjour {prenom},', 'Bonjour,'), c);
      assert.ok(r.corps.startsWith('Bonjour,\n'), c);
    }
  });
});

// SUIVI-COLIS-1202 (2026-12-02) : T150 cite la date d'une livraison déjà faite, lue chez le transporteur ; sans date, le texte d'avant.
describe('T150 avec la date de livraison lue', () => {
  const v = { prenom: 'Camille', numero_commande: '#15400', lien_suivi: 'https://colisprive.com/moncolis/pages/detailColis.aspx?numColis=AB12345678' };
  it('date passée JJ/MM/AAAA : la phrase datée remplace la ligne « Après vérification » ; un seul jour cité', () => {
    const r = rendreMessage('T150', { ...v, livre_le: '12/11/2026' });
    assert.match(r.corps, /votre commande #15400 a été livrée le 12\/11\/2026 selon le transporteur\. Vous pouvez consulter le détail de la livraison avec ce lien : https:\/\/colisprive\.com\//);
    assert.ok(!r.corps.includes('indiquée comme livrée'));
    assert.equal((r.corps.match(/\d{2}\/\d{2}\/\d{4}/g) ?? []).length, 1);
  });
  it('sans date : texte d\'avant ; date hors format : refusée (variable_invalide)', () => {
    assert.match(rendreMessage('T150', v).corps, /est indiquée comme livrée par le transporteur/);
    assert.match(rendreMessage('T150', { ...v, livre_le: null }).corps, /est indiquée comme livrée/);
    for (const d of ['2026-11-12', '12/11', 'demain', '32/11/2026'])
      assert.throws(() => rendreMessage('T150', { ...v, livre_le: d }), (e: ErreurModele) => e.code === 'variable_invalide', d);
  });
});
