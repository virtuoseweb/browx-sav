// Rendu de la fiche de validation (components/fiche-validation.tsx, migration 0038) : pièces avec leur raison, champs par réclamation, sort de la
// réclamation validée, gestes coupés et nommés. node --test ne lit pas le JSX : crochet de chargement (comme lib/pieces-jointes-rendu.spec.ts) ;
// rendu par react-dom/server, sans navigateur. Mutants attendus : case d'une pièce écartée cochable, raison d'une pièce cachée, formulaire rendu
// malgré une validation en cours, bouton actif sur une demande prise en main, n° de réclamation absent : chacun fait échouer ce fichier.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { trouverMotsInterdits } from './mots-equipe.ts';
import { valeurEmpreinte } from './pieces-jointes.ts';
import type { ValidationDuDossier } from '../../store/validations.ts';

registerHooks({
  resolve: (specifier, context, nextResolve) => nextResolve(specifier === 'next/navigation' ? 'next/navigation.js' : specifier, context),
  load: (url, context, nextLoad) => {
    if (url.startsWith('file:') && url.endsWith('.css')) return { format: 'module', source: 'export default {};', shortCircuit: true };
    if (!url.startsWith('file:') || !url.endsWith('.tsx')) return nextLoad(url, context);
    const source = readFileSync(fileURLToPath(url), 'utf8');
    const { outputText } = ts.transpileModule(source, {
      fileName: fileURLToPath(url),
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: 'module', source: outputText, shortCircuit: true };
  },
});

type Module = typeof import('../components/fiche-validation.tsx');
const M = await import(new URL('../components/fiche-validation.tsx', import.meta.url).href) as Module;
type Props = Parameters<Module['FicheValidation']>[0];
const rendre = (p: Props): string => renderToStaticMarkup(createElement(M.FicheValidation as ComponentType<Props>, p));

const rien = async () => {};
const FIL = valeurEmpreinte('fil-fictif-1');
const M2 = valeurEmpreinte('msg-fictif-2');
const base: Props = {
  dossierId: 42,
  offre: { fil: FIL, code: 'F2', vu: M2, commande: '#15400' },
  proposees: {
    messages: [{ valeur: valeurEmpreinte('msg-fictif-1'), date: Date.parse('2026-11-12T08:00:00Z') }, { valeur: M2, date: Date.parse('2026-11-13T08:00:00Z') }],
    pieces: [
      { valeur: `${M2}/2`, nom: 'IMG_0001.jpg', taille: 2048, raison: null },
      { valeur: `${M2}/3`, nom: 'IMG_0002.HEIC', taille: 2048, raison: 'piece_type_refuse' },
      { valeur: `${M2}/4`, nom: 'video.png', taille: 6 * 1024 * 1024, raison: 'piece_trop_lourde' },
    ],
  },
  validations: [], filValidation: null, envoiOuvert: { F2: false, F3: false }, priseEnMain: false, lancement: true, retour: null, champ: null,
  quand: () => 'le 13 novembre', valider: rien, relancer: rien, annuler: rien,
};
const v = (o: Partial<ValidationDuDossier> = {}): ValidationDuDossier => ({
  id: 5, filId: 'fil-fictif-1', codeAction: 'F2', commande: '#15400', auteur: 'membre@exemple.test', creeLe: new Date('2026-11-17T09:00:00Z'), statut: 'validee', pieces: 1, ticket: null, ...o,
});
const lignesPieces = (html: string): string[] => html.split('<li data-piece-proposee=').slice(1);
// Texte visible hors des noms écrits par la cliente (data-texte-cliente), sans balises.
const texteEquipe = (html: string): string => html.replace(/<span class="pj-nom" data-texte-cliente="">[^<]*<\/span>/g, ' ').replace(/<[^>]+>/g, ' ');

describe('fiche de validation', () => {
  it('rien à valider ni validé : aucun balisage', () => {
    assert.equal(rendre({ ...base, offre: null }), '');
  });

  it('pièces : toutes listées ; une pièce écartée n\'est pas cochable et dit sa raison ; « Ouvrir » par empreintes seulement', () => {
    const html = rendre(base);
    const [admise, heic, lourde] = lignesPieces(html);
    assert.match(admise!, /^"admise"/);
    assert.match(admise!, new RegExp(`<input type="checkbox" name="piece" value="${M2}/2"/>`));
    assert.ok(admise!.includes(`href="/api/piece?dossier=42&amp;fil=${encodeURIComponent(FIL)}&amp;message=${encodeURIComponent(M2)}&amp;partie=2"`), admise);
    assert.match(heic!, /disabled=""/);
    assert.match(heic!, /Format non accepté par Futurlog \(jpg, png ou pdf seulement\)/);
    assert.match(lourde!, /disabled=""/);
    assert.match(lourde!, /Plus de 5 Mo/);
    assert.ok(!html.includes('fil-fictif-1') && !html.includes('msg-fictif-2'), 'aucun identifiant brut');
  });

  it('F2 : message cité et quatre champs ; F3 : date et signature ; envoi coupé dit tel quel', () => {
    const f2 = rendre(base);
    for (const k of ['sku', 'quantite', 'produit_et_quantite_commandes', 'produit_et_quantite_recus', 'cite']) assert.ok(f2.includes(`name="${k}"`), k);
    assert.ok(f2.includes('data-envoi-reclamation="coupe"') && f2.includes('la réclamation ne part pas tant qu’il reste coupé'));
    assert.ok(f2.includes(`name="vu" value="${M2}"`));
    const f3 = rendre({ ...base, offre: { ...base.offre!, code: 'F3' }, envoiOuvert: { F2: false, F3: true } });
    assert.ok(f3.includes('name="date_livraison"') && f3.includes('type="date"') && f3.includes('name="signature_livraison"'));
    assert.ok(!f3.includes('name="sku"') && !f3.includes('name="cite"'));
    assert.ok(f3.includes('data-envoi-reclamation="ouvert"'));
    // F3 seul : aucune réponse type à la cliente n'est promise (revue de l'intégration, 2026-11-21) ; F2 garde sa phrase.
    assert.ok(f3.includes('Aucun e-mail ne part à la cliente') && !f3.includes('puis la réponse type à la cliente'), f3);
    const f2ouvert = rendre({ ...base, envoiOuvert: { F2: true, F3: false } });
    assert.ok(f2ouvert.includes('puis la réponse type à la cliente'));
  });

  it('bouton coupé et raison nommée : demande prise en main, lancement impossible, Gmail illisible, aucune pièce lisible', () => {
    assert.match(rendre(base), /data-etat="actif"/);
    for (const [nom, p, raison] of [
      ['prise en main', { priseEnMain: true }, 'rendez-la au service'],
      ['sans lancement', { lancement: false }, 'Validation indisponible'],
      ['gmail', { proposees: null }, 'ne sont pas lisibles'],
      ['aucune lisible', { proposees: { ...base.proposees!, pieces: base.proposees!.pieces.slice(1) } }, 'aucune pièce lisible'],
    ] as const) {
      const html = rendre({ ...base, ...p } as Props);
      assert.match(html, /data-etat="coupe"/, nom);
      assert.match(html, /<button type="submit" class="bouton bouton-principal" disabled=""/, nom);
      assert.ok(html.includes(raison), nom);
    }
  });

  it('validée : son sort, jamais un second formulaire ; en attente : Relancer et Annuler ; envoyée : son n°, sans annulation', () => {
    const attente = rendre({ ...base, validations: [v()], filValidation: FIL, envoiOuvert: { F2: true, F3: false } });
    assert.ok(!attente.includes('data-fiche-validation='), 'formulaire fermé');
    assert.match(attente, /data-sort="attente"/);
    assert.ok(attente.includes('Réclamation (erreur de préparation) validée par membre@exemple.test, le 13 novembre'));
    assert.ok(attente.includes('data-relancer-validation="5"') && attente.includes('data-annuler-validation="5"'));
    assert.match(rendre({ ...base, validations: [v()] }), /data-sort="gardee"/);
    // DOCUMENTS-IA-1223 : une réclamation ouverte par le service ne se lit pas comme le clic d'une personne.
    assert.ok(rendre({ ...base, validations: [v({ auteur: 'service' })] }).includes('Réclamation (erreur de préparation) ouverte par le service après lecture des documents, le 13 novembre'));
    const envoyee = rendre({ ...base, validations: [v({ ticket: { statut: 'cree', numero: '106700' } })] });
    assert.ok(envoyee.includes('Réclamation envoyée à Futurlog, n° 106700'));
    assert.ok(!envoyee.includes('data-annuler-validation') && !envoyee.includes('data-relancer-validation'));
    assert.ok(rendre({ ...base, validations: [v({ ticket: { statut: 'ambigu', numero: null } })] }).includes('Réclamation à vérifier chez Futurlog'));
    const annulee = rendre({ ...base, validations: [v({ statut: 'annulee' })] });
    assert.match(annulee, /data-sort="annulee"/);
    assert.ok(annulee.includes('data-fiche-validation="F2"'), 'annulée : la fiche se rouvre');
    // Revue adverse du 2026-11-17 : une réclamation partie (ou en cours, ou d'issue inconnue) n'est jamais affichée « annulée » ; un refus sûr (echec) si.
    const partieApresAnnulation = rendre({ ...base, validations: [v({ statut: 'annulee', ticket: { statut: 'cree', numero: '106700' } })] });
    assert.match(partieApresAnnulation, /data-sort="cree"/);
    assert.ok(partieApresAnnulation.includes('Réclamation envoyée à Futurlog, n° 106700') && !partieApresAnnulation.includes('data-annuler-validation'));
    assert.match(rendre({ ...base, validations: [v({ statut: 'annulee', ticket: { statut: 'prevu', numero: null } })] }), /data-sort="prevu"/);
    assert.match(rendre({ ...base, validations: [v({ statut: 'annulee', ticket: { statut: 'echec', numero: null } })] }), /data-sort="annulee"/);
  });

  it('retours : liste fermée ; un code inconnu ne montre jamais le code', () => {
    assert.ok(rendre({ ...base, retour: 'lancee' }).includes('Réclamation validée : le service la relit'));
    const inconnu = rendre({ ...base, retour: 'code_machine_inconnu' });
    assert.ok(inconnu.includes('La validation n’a pas abouti') && !inconnu.includes('code_machine_inconnu'));
    assert.match(rendre({ ...base, retour: 'saisie_invalide', champ: 'sku' }), /data-champ="sku" data-champ-refuse=""/);
  });

  it('aucun mot interdit pour l\'équipe : libellés, retours et pages rendues', () => {
    const textes = [...Object.values(M.RETOUR_VALIDATION).map((r) => r.texte), JSON.stringify(M.FICHE)];
    for (const t of textes) assert.deepEqual(trouverMotsInterdits(t.replace(/"[A-Za-z0-9_]+":/g, '')).map((x) => x.mot), [], t.slice(0, 80));
    for (const p of [base, { ...base, priseEnMain: true }, { ...base, validations: [v({ ticket: { statut: 'cree', numero: '106700' } })] }]) {
      assert.deepEqual(trouverMotsInterdits(texteEquipe(rendre(p as Props))).map((x) => x.mot), []);
    }
  });
});
