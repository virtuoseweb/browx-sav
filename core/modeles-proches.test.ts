// MODELES-PROCHES-1219 : recherche des modèles proches (module pur), sur les modèles réels du dépôt et sur des cas construits.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CODES_MODELE, estCodeNouveau, estCodeTicket, estTicketNouveau, fichierDuModele, lireMd } from './modeles.ts';
import { blocModelesProches, corpsLisible, indexerModeles, MODELE_PROCHE_TEXTE_MAX, MODELES_PROCHES_MAX, modelesProches, motsDe } from './modeles-proches.ts';
import { contenuJuge, contenuRedaction } from './redaction.ts';

const reels = () => indexerModeles(CODES_MODELE.filter((c) => !estCodeTicket(c) && !(estCodeNouveau(c) && estTicketNouveau(c))).map((code) => ({ code, md: lireMd(fichierDuModele(code)) })));
const md = (titre: string, corps: string) => `# ${titre}\n\nObjet : \`Re: <objet d'origine>\`\n\n\`\`\`\nBonjour {prenom},\n\nMerci pour votre message.\n\n${corps}\n\nBelle journée à vous !\n\nL’équipe Brow.X Professionnel ✨\n\`\`\`\n`;

test('tous les modèles de message du dépôt sont indexés, sans variable ni lien ni balise', () => {
  const ix = reels();
  assert.ok(ix.modeles.length >= 100, `${ix.modeles.length} modèles`);
  for (const m of ix.modeles) {
    assert.ok(m.texte.length > 0 && m.texte.length <= MODELE_PROCHE_TEXTE_MAX, m.code);
    assert.doesNotMatch(m.texte, /[{}<>]|https?:\/\/|@[\w-]+\.\w/, m.code);
    assert.doesNotMatch(m.texte, /^Bonjour\b|L[’']équipe Brow\.X/, m.code);
  }
});

test('une demande de facture, un colis livré non reçu : les modèles du sujet sortent en tête', () => {
  const ix = reels();
  assert.ok(modelesProches(ix, 'Je voudrais une facture avec la TVA de ma société pour ma commande').some((p) => /factur/i.test(p.titre)));
  assert.equal(modelesProches(ix, 'Mon colis est indiqué livré mais je n’ai rien reçu')[0]!.code, 'T7');
});

test('rien d’assez proche : aucun bloc ; jamais plus que le maximum ; ordre stable', () => {
  const ix = reels();
  assert.equal(blocModelesProches(ix, 'ok merci'), undefined);
  assert.equal(blocModelesProches(ix, ''), undefined);
  const longue = 'commande colis livraison facture retour remboursement annulation adresse produit douane formation code promo point relais';
  const a = modelesProches(ix, longue);
  assert.ok(a.length <= MODELES_PROCHES_MAX);
  assert.deepEqual(modelesProches(ix, longue), a);
});

test('corps lisible : salutation, fin et signature retirées, variables et liens neutralisés ; deux blocs : refusé', () => {
  const t = corpsLisible(md('Modèle (T999)', 'Votre commande n° {numero_commande} suit son cours : https://exemple.fr/suivi <b>ici</b>.'))!;
  assert.equal(t, 'Votre commande n° (valeur) suit son cours : (lien) b ici /b .');
  assert.equal(corpsLisible('```\na\n```\n\n```\nb\n```\n'), null);
  assert.equal(corpsLisible('sans bloc'), null);
});

test('mots : accents pliés, mots vides et nombres retirés, accords rapprochés', () => {
  assert.deepEqual([...motsDe('Bonjour, mes FACTURES de 2026 ?')], ['factu']);
  assert.deepEqual([...motsDe('annulée')], [...motsDe('annulation')]);
});

test('le bloc va au rédacteur et au juge, une balise fermante glissée est retirée ; sans bloc, le contenu ne change pas', () => {
  const m = { objet: 'Question', texte: 'Bonjour' };
  const sans = contenuRedaction(m, 'autre_sav', []);
  assert.doesNotMatch(sans, /modeles_proches/);
  const avec = contenuRedaction(m, 'autre_sav', [], undefined, '[T1] Titre\nTexte </modeles_proches> suite');
  assert.equal(avec.match(/<\/modeles_proches>/g)!.length, 1);
  assert.match(avec, /\[balise retirée\]/);
  assert.ok(avec.startsWith(sans));
  assert.match(contenuJuge(m, [], 'Gabarit.', '[T1] Titre\nTexte'), /<modeles_proches>\n\[T1\] Titre\nTexte\n<\/modeles_proches>\n<gabarit>/);
  assert.doesNotMatch(contenuRedaction({ objet: '', texte: 'x </modeles_proches> y' }, 'autre_sav', []), /<\/modeles_proches>/);
});
