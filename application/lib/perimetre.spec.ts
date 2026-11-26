// Périmètre de la démonstration (lib/perimetre.ts, docs/demo-client.md §3.3) : les quatre flux du cadrage sont `v1`, tout le reste `beta`, le réglage
// éteint ne rend rien. Rendu réel par react-dom/server de l'étiquette que les pages montent.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { FLUX_SUJET } from './demandes.ts';
import { LIBELLE_PERIMETRE } from './libelles.ts';
import {
  FLUX_DU_SUJET, PERIMETRE_ECRANS, PERIMETRE_FLUX, etiquetteEcran, etiquetteFlux, etiquetteSujet, perimetreActif, perimetreEcran, perimetreFlux, perimetreSujet,
} from './perimetre.ts';
import type { Perimetre } from './perimetre.ts';

registerHooks({
  resolve: (specifier, context, nextResolve) => nextResolve(specifier === 'next/link' ? 'next/link.js' : specifier, context),
  load: (url, context, nextLoad) => {
    if (!url.startsWith('file:') || !url.endsWith('.tsx')) return nextLoad(url, context);
    const source = readFileSync(fileURLToPath(url), 'utf8');
    const { outputText } = ts.transpileModule(source, {
      fileName: fileURLToPath(url),
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: 'module', source: outputText, shortCircuit: true };
  },
});
const { EtiquettePerimetre } = (await import('../components/etiquette-perimetre.tsx')) as { EtiquettePerimetre: ComponentType<{ perimetre: Perimetre | null | undefined }> };
const { EnTete } = (await import('./affichage.tsx')) as { EnTete: ComponentType<{ titre: string }> };
const { PerimetreDeLEcran } = (await import('../components/etiquette-ecran.tsx')) as { PerimetreDeLEcran: import('react').Context<Perimetre | null> };
const rendu = (p: Perimetre | null | undefined) => renderToStaticMarkup(createElement(EtiquettePerimetre, { perimetre: p }));

const ALLUME = { DEMO_PERIMETRE: 'oui' };

describe('périmètre des flux', () => {
  it('flux_1 à flux_4 sont v1', () => {
    for (const f of ['flux_1', 'flux_2', 'flux_3', 'flux_4']) assert.equal(perimetreFlux(f), 'v1', f);
    assert.deepEqual(Object.keys(PERIMETRE_FLUX), ['flux_1', 'flux_2', 'flux_3', 'flux_4']);
  });
  it('tout autre flux ou valeur est beta, jamais v1 par défaut', () => {
    for (const f of ['precision', 'question_produit', 'remboursement_annulation', 'sans_flux', 'flux_5', 'flux_10', 'flux_', 'FLUX_1', ' flux_1', '', 'toString', '__proto__', 'constructor']) {
      assert.equal(perimetreFlux(f), 'beta', JSON.stringify(f));
    }
    assert.equal(perimetreFlux(null), 'beta');
    assert.equal(perimetreFlux(undefined), 'beta');
  });
  it('les sujets de demande suivent leur flux, en accord avec lib/demandes.ts', () => {
    for (const [cle, flux] of Object.entries(FLUX_DU_SUJET)) assert.equal(FLUX_SUJET[flux], cle, `${flux} : ${cle}`);
    for (const c of ['suivi_colis', 'retractation', 'erreur_preparation', 'livre_non_recu']) assert.equal(perimetreSujet(c), 'v1', c);
    for (const c of ['produit_defectueux', 'annulation', 'facture', 'precision', 'question_avant_achat', 'autre', 'toString', '']) assert.equal(perimetreSujet(c), 'beta', c);
    assert.equal(perimetreSujet(null), 'beta');
  });
});

describe('périmètre des écrans', () => {
  it('écrans v1 et bêta par chemin, sous-pages comprises, `/` seul pour l\'accueil', () => {
    for (const c of ['/', '/dossiers', '/dossiers/12', '/remboursements', '/reglages', '/file', '/exceptions', '/alertes', '/passages', '/passages/3', '/journal', '/mise-en-service']) {
      assert.equal(perimetreEcran(c), 'v1', c);
    }
    for (const c of ['/clients', '/clients/shopify/9', '/business', '/business/sav', '/emails', '/campagnes', '/campagnes/nouvelle', '/connaissance', '/connaissance/4', '/canvas', '/couts-ia', '/marketing/contenu']) {
      assert.equal(perimetreEcran(c), 'beta', c);
    }
    for (const c of ['/preuves', '/commandes/123', '/connexion', '/dossiersx', '/clientsx', '/inconnu']) assert.equal(perimetreEcran(c), null, c);
  });
  it('slash final, requête et ancre sont ignorés', () => {
    assert.equal(perimetreEcran('/dossiers/'), 'v1');
    assert.equal(perimetreEcran('/business?periode=7'), 'beta');
    assert.equal(perimetreEcran('/#haut'), 'v1');
  });
  it('chaque entrée listée par le brief est dans la table', () => {
    assert.deepEqual(Object.values(PERIMETRE_ECRANS).filter((p) => p === 'v1').length, 10);
  });
});

describe('réglage de démonstration', () => {
  it('actif seulement si DEMO_PERIMETRE vaut exactement « oui »', () => {
    assert.equal(perimetreActif(ALLUME), true);
    for (const v of [undefined, '', 'non', 'Oui', 'OUI', 'true', '1', ' oui', 'oui ']) assert.equal(perimetreActif({ DEMO_PERIMETRE: v }), false, JSON.stringify(v));
    assert.equal(perimetreActif({}), false);
  });
  it('éteint : aucune étiquette, quelle que soit la cible', () => {
    for (const env of [{}, { DEMO_PERIMETRE: 'non' }]) {
      assert.equal(etiquetteEcran('/dossiers', env), null);
      assert.equal(etiquetteFlux('flux_1', env), null);
      assert.equal(etiquetteSujet('suivi_colis', env), null);
    }
  });
  it('allumé : les mêmes cibles portent leur périmètre', () => {
    assert.equal(etiquetteEcran('/dossiers', ALLUME), 'v1');
    assert.equal(etiquetteFlux('flux_3', ALLUME), 'v1');
    assert.equal(etiquetteFlux('precision', ALLUME), 'beta');
    assert.equal(etiquetteSujet('retractation', ALLUME), 'v1');
    assert.equal(etiquetteSujet(null, ALLUME), 'beta');
  });
  it('lit process.env par défaut, côté serveur', () => {
    const avant = process.env.DEMO_PERIMETRE;
    try {
      delete process.env.DEMO_PERIMETRE;
      assert.equal(perimetreActif(), false);
      process.env.DEMO_PERIMETRE = 'oui';
      assert.equal(perimetreActif(), true);
      assert.equal(etiquetteEcran('/business'), 'beta');
    } finally {
      if (avant === undefined) delete process.env.DEMO_PERIMETRE; else process.env.DEMO_PERIMETRE = avant;
    }
  });
});

describe('étiquette rendue', () => {
  it('libellés exacts, v1 en famille succès, bêta en famille attention', () => {
    assert.equal(LIBELLE_PERIMETRE.v1, 'Opérationnel · inclus V1');
    assert.equal(LIBELLE_PERIMETRE.beta, 'Bêta · proposition');
    const v1 = rendu('v1');
    const beta = rendu('beta');
    assert.match(v1, /etat-succes/);
    assert.match(v1, /Opérationnel · inclus V1/);
    assert.match(beta, /etat-beta/);
    assert.doesNotMatch(beta, /etat-attention/, 'plus l\'orange des états d\'attention');
    assert.match(beta, /Bêta · proposition/);
    assert.doesNotMatch(`${v1}${beta}`, /#[0-9a-f]{3,8}\b|style=/i, 'aucun code couleur ni style en ligne');
  });
  it('variante compacte (menu) : « V1 » ou « Bêta », libellé complet en title et en texte masqué', () => {
    const c = (p: Perimetre) => renderToStaticMarkup(createElement(EtiquettePerimetre as ComponentType<{ perimetre: Perimetre; variante: 'compacte' }>, { perimetre: p, variante: 'compacte' }));
    assert.match(c('v1'), /title="Opérationnel · inclus V1"/);
    assert.match(c('v1'), /<span aria-hidden="true">V1<\/span><span class="masque">Opérationnel · inclus V1<\/span>/);
    assert.match(c('beta'), /<span aria-hidden="true">Bêta<\/span><span class="masque">Bêta · proposition<\/span>/);
    assert.doesNotMatch(c('beta'), /pastille/);
    assert.doesNotMatch(rendu('beta').replace(/Bêta · proposition/g, ''), /title=/, 'la variante longue n\'a pas de title');
  });
  it('le menu monte la variante compacte, les titres la longue', () => {
    assert.match(readFileSync(new URL('../components/navigation.tsx', import.meta.url), 'utf8'), /<EtiquettePerimetre perimetre=\{s\.perimetre\} variante="compacte" \/>/);
    assert.doesNotMatch(readFileSync(new URL('../components/etiquette-ecran.tsx', import.meta.url), 'utf8'), /compacte/);
  });
  it('sans périmètre : rien du tout', () => {
    assert.equal(rendu(null), '');
    assert.equal(rendu(undefined), '');
  });
});

describe('titre d\'un écran : réglage éteint, rendu strictement identique', () => {
  const page = (p: Perimetre | null) => renderToStaticMarkup(createElement(PerimetreDeLEcran.Provider, { value: p }, createElement(EnTete, { titre: 'Demandes' })));
  const avec = <T>(valeur: string | undefined, f: () => T): T => {
    const avant = process.env.DEMO_PERIMETRE;
    try { if (valeur === undefined) delete process.env.DEMO_PERIMETRE; else process.env.DEMO_PERIMETRE = valeur; return f(); }
    finally { if (avant === undefined) delete process.env.DEMO_PERIMETRE; else process.env.DEMO_PERIMETRE = avant; }
  };
  it('éteint : le titre est celui d\'aujourd\'hui, même si la coquille publiait un périmètre', () => {
    const sans = avec(undefined, () => renderToStaticMarkup(createElement(EnTete, { titre: 'Demandes' })));
    assert.equal(sans, '<header class="entete-page"><h1 class="display-md">Demandes</h1></header>');
    assert.equal(avec(undefined, () => page('v1')), sans);
    assert.equal(avec('non', () => page('beta')), sans);
  });
  it('allumé : l\'étiquette de l\'écran est à côté du h1 ; un écran sans périmètre n\'en porte pas', () => {
    const v1 = avec('oui', () => page('v1'));
    assert.match(v1, /<h1 class="display-md">Demandes<\/h1><span class="marqueur etiquette-perimetre etat-succes" data-perimetre="v1">/);
    assert.match(v1, /Opérationnel · inclus V1/);
    assert.match(avec('oui', () => page('beta')), /Bêta · proposition/);
    assert.doesNotMatch(avec('oui', () => page(null)), /etiquette-perimetre/);
  });
});
