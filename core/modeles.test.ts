import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  CODES_TICKET, DOSSIER_MODELES, ErreurModele, FICHIERS_TICKETS, LIEN_PORTAIL, attestationLivreNonRecu, fichierMessage, lirePiece,
  rendreMessage, rendreTicket,
} from './modeles.ts';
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

  it('T7 : DPD, Mondial Relay, code inconnu ou absent, plusieurs colis : aucune pièce, jamais la générique', () => {
    const cas: [string | null, number, string][] = [
      ['DPD_CLA', 1, 'attestation_dpd_incomplete'], ['DPC_X', 1, 'attestation_dpd_incomplete'],
      ['MRE_24R', 1, 'livre_non_recu_mondial_relay'], ['ENL_COL', 1, 'transporteur_inconnu'], [null, 1, 'transporteur_inconnu'],
      ['GLS_DEU', 2, 'colis_multiples'], ['UPS_STD', 0, 'colis_multiples'],
    ];
    for (const [t, n, motif] of cas) {
      assert.throws(() => attestationLivreNonRecu(t, n), erreur('piece_refusee', [motif]), String(t));
      assert.throws(() => rendreMessage('T7', { numero_commande: '#15400', transporteur: t, colis: n }), erreur('piece_refusee', [motif]));
    }
    assert.throws(() => rendreMessage('T7', { numero_commande: '#15400' }), erreur('piece_refusee', ['colis_multiples']));
  });

  it('T4 : attestation de non-conformité jointe (rattachement non confirmé, question 8)', () => {
    const r = rendreMessage('T4', { prenom: 'Camille', numero_commande: '#15400' });
    assert.equal(r.objet, 'Suivi de votre commande n°#15400');
    assert.deepEqual(r.pieces.map((p) => [p.nom, p.type]), [['attestation-non-conformite-commande.pdf', 'application/pdf']]);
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
