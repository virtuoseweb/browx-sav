// Rendu par rôle des éléments partagés de lib/affichage.tsx (lot U1) : Motif, SourceIndisponible, LuEnDirect, MentionCliente. Équipe : son mot,
// sans code, sans empreinte, sans infobulle technique ; administration (rôle par défaut) : le balisage d'avant U1, à l'identique.
// node --test ne lit pas le JSX : un crochet de chargement (module.registerHooks) transpile les .tsx avec typescript (jsx react-jsx) au
// moment de l'import ; le rendu passe par react-dom/server, sans navigateur.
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
import { libelleMotif } from './libelles.ts';
import { CLIENTE_EQUIPE, PHRASES, SOURCE_INDISPONIBLE_EQUIPE } from './vocabulaire-equipe.ts';
import { raisonExacte } from './vocabulaire-categories.ts';
import type { Indisponible } from './lecture-directe.ts';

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

type Composants = {
  Motif: ComponentType<{ motif: string; regle?: string; role?: 'admin' | 'equipe' }>;
  SourceIndisponible: ComponentType<{ source: string; lecture: Indisponible; role?: 'admin' | 'equipe' }>;
  LuEnDirect: ComponentType<{ role?: 'admin' | 'equipe' }>;
  MentionCliente: ComponentType<{ connu: boolean | null; role?: 'admin' | 'equipe' }>;
};
const A = await import(new URL('./affichage.tsx', import.meta.url).href) as Composants;
const { MentionClient } = await import(new URL('./categorie.tsx', import.meta.url).href) as { MentionClient: ComponentType<{ connu: boolean | null }> };
const rendre = <P extends object>(C: ComponentType<P>, p: P): string => renderToStaticMarkup(createElement(C, p));
// Texte visible et attributs d'un balisage, pour le balayage des mots de l'équipe.
const texte = (html: string) => html.replace(/<[^>]*>/g, ' ');

// Équipe : aucun title, aucune classe code, aucun des codes passés, aucun mot interdit.
function propreEquipe(html: string, codes: string[]) {
  assert.doesNotMatch(html, /\stitle=/, html);
  assert.doesNotMatch(html, /class="[^"]*\bcode\b/, html);
  for (const c of codes) assert.ok(!html.includes(c), `${c} dans ${html}`);
  assert.deepEqual(trouverMotsInterdits(texte(html)), [], html);
}

describe('Motif', () => {
  it('équipe : son mot, ou « Demande à lire » pour un motif réservé ou inconnu ; jamais le code ni la règle', () => {
    const connu = 'divergence_ab';
    assert.equal(rendre(A.Motif, { motif: connu, regle: 'R12', role: 'equipe' }), `<span>${raisonExacte(connu)}</span>`);
    assert.equal(rendre(A.Motif, { motif: 'motif_inconnu_x', regle: 'R12', role: 'equipe' }), `<span>${PHRASES.motifALire}</span>`);
    assert.equal(rendre(A.Motif, { motif: 'exclusion_spam', role: 'equipe' }), `<span>${PHRASES.motifALire}</span>`);
    for (const m of [connu, 'motif_inconnu_x', 'exclusion_spam']) propreEquipe(rendre(A.Motif, { motif: m, regle: 'R12', role: 'equipe' }), [m, 'R12']);
  });
  it('administration (défaut) : libellé et code en infobulle ; motif hors table par son code ; identique sans rôle', () => {
    const l = libelleMotif('divergence_ab')!;
    assert.equal(rendre(A.Motif, { motif: 'divergence_ab', regle: 'R12' }), `<span title="divergence_ab · R12">${l}</span>`);
    assert.equal(rendre(A.Motif, { motif: 'divergence_ab' }), `<span title="divergence_ab">${l}</span>`);
    assert.equal(rendre(A.Motif, { motif: 'motif_inconnu_x', regle: 'R12' }), '<span class="code" title="R12">motif_inconnu_x</span>');
    assert.equal(rendre(A.Motif, { motif: 'divergence_ab', regle: 'R12', role: 'admin' }), rendre(A.Motif, { motif: 'divergence_ab', regle: 'R12' }));
  });
});

describe('SourceIndisponible', () => {
  const refus: Indisponible = { etat: 'indisponible', raison: 'refus', code: 'shopify_401', statut: 401 };
  it('équipe : une phrase (ce qui s\'est passé, quoi faire), sans code, sans marqueur, sans infobulle, pour chaque raison', () => {
    for (const raison of ['non_configure', 'delai', 'refus', 'erreur'] as const) {
      const html = rendre(A.SourceIndisponible, { source: 'Shopify', lecture: { ...refus, raison }, role: 'equipe' });
      assert.equal(html, `<p class="indisponible indisponible-equipe" role="status" data-source="shopify" data-raison="${raison}">${SOURCE_INDISPONIBLE_EQUIPE[raison]('Shopify')}</p>`);
      propreEquipe(html, ['shopify_401', '401', 'marqueur']);
    }
  });
  it('administration (défaut) : marqueur « Shopify indisponible », code en infobulle, raison technique, à l\'identique', () => {
    assert.equal(rendre(A.SourceIndisponible, { source: 'Shopify', lecture: refus }),
      '<div class="indisponible" role="status" data-source="shopify" data-raison="refus"><span class="marqueur etat-attention" title="shopify_401">'
      + '<span class="pastille" aria-hidden="true"></span>Shopify indisponible</span><span class="secondaire">accès refusé</span></div>');
    assert.equal(rendre(A.SourceIndisponible, { source: 'Shopify', lecture: refus, role: 'admin' }), rendre(A.SourceIndisponible, { source: 'Shopify', lecture: refus }));
  });
});

describe('LuEnDirect', () => {
  it('équipe : rien ; administration (défaut) : « lu en direct »', () => {
    assert.equal(rendre(A.LuEnDirect, { role: 'equipe' }), '');
    assert.equal(rendre(A.LuEnDirect, {}), '<span class="secondaire">lu en direct</span>');
    assert.equal(rendre(A.LuEnDirect, { role: 'admin' }), rendre(A.LuEnDirect, {}));
  });
});

describe('MentionCliente', () => {
  it('équipe : « Cliente Brow.X », « Pas encore cliente », rien si non vérifié', () => {
    assert.equal(rendre(A.MentionCliente, { connu: true, role: 'equipe' }), `<span class="caption secondaire" data-client="connu">${CLIENTE_EQUIPE.connu}</span>`);
    assert.equal(rendre(A.MentionCliente, { connu: false, role: 'equipe' }), `<span class="caption secondaire" data-client="nouveau">${CLIENTE_EQUIPE.nouveau}</span>`);
    assert.equal(rendre(A.MentionCliente, { connu: null, role: 'equipe' }), '');
    for (const connu of [true, false]) propreEquipe(rendre(A.MentionCliente, { connu, role: 'equipe' }), []);
  });
  it('administration (défaut) : le rendu de MentionClient (lib/categorie.tsx), à l\'identique', () => {
    for (const connu of [true, false, null]) {
      assert.equal(rendre(A.MentionCliente, { connu }), rendre(MentionClient, { connu }));
      assert.equal(rendre(A.MentionCliente, { connu, role: 'admin' }), rendre(MentionClient, { connu }));
    }
  });
});

const crm = await import(new URL('../components/crm.tsx', import.meta.url).href) as {
  LienCommande: ComponentType<{ numero: string; className?: string }>;
  GroupeIllisible: ComponentType<{ groupe: string; href: string; lecture: Indisponible; role: 'admin' | 'equipe' }>;
  commandeAffichable: (n: string) => boolean;
};


describe('Shopify fiable · quota, groupe illisible, liens de commande', () => {
  const quota: Indisponible = { etat: 'indisponible', raison: 'quota', code: 'THROTTLED' };
  const delai: Indisponible = { etat: 'indisponible', raison: 'delai', code: null };
  it('équipe : le quota se dit « Shopify limite les lectures un instant » (et plus « pas de réponse dans le délai »), sans code', () => {
    const html = rendre(A.SourceIndisponible, { source: 'Shopify', lecture: quota, role: 'equipe' as const });
    assert.match(html, /Shopify limite les lectures un instant\. Réessayez dans une minute\./);
    assert.doesNotMatch(html, /THROTTLED|délai/);
    propreEquipe(html, ['THROTTLED']);
    assert.doesNotMatch(rendre(A.SourceIndisponible, { source: 'Shopify', lecture: quota }), /dans le délai/);
    assert.match(rendre(A.SourceIndisponible, { source: 'Shopify', lecture: delai }), /pas de réponse dans le délai/);
  });

  it('groupe illisible : phrase claire, bouton Réessayer vers la même adresse, lien vers les dossiers SAV (administration seulement), aucune liste de clientes', () => {
    const admin = rendre(crm.GroupeIllisible, { groupe: 'À risque', href: '/clients?segment=a_risque', lecture: delai, role: 'admin' as const });
    assert.match(admin, /Je n’ai pas pu lire le groupe À risque dans Shopify\./);
    assert.match(admin, /<a class="bouton bouton-principal" data-reessayer="true" href="\/clients\?segment=a_risque">Réessayer<\/a>/);
    assert.match(admin, /href="\/clients\?vue=sav"/);
    assert.doesNotMatch(admin, /<table|empreinte/);
    const equipe = rendre(crm.GroupeIllisible, { groupe: 'À relancer', href: '/clients?segment=a_risque', lecture: quota, role: 'equipe' as const });
    assert.match(equipe, /Je n’ai pas pu lire le groupe À relancer dans Shopify\./);
    assert.match(equipe, /Réessayer/);
    assert.doesNotMatch(equipe, /vue=sav/);
    propreEquipe(equipe, ['THROTTLED']);
  });

  it('CRM-AUDIT-VISUEL-1203 : Shopify non branché ou refusé dit « Prévenez Simon » sans bouton Réessayer qui le contredirait ; l’administration garde la vue des dossiers SAV en action principale', () => {
    for (const raison of ['non_configure', 'refus'] as const) {
      const lecture: Indisponible = { etat: 'indisponible', raison, code: null };
      const equipe = rendre(crm.GroupeIllisible, { groupe: 'Toutes', href: '/clients', lecture, role: 'equipe' as const });
      assert.match(equipe, /Prévenez Simon/);
      assert.doesNotMatch(equipe, /Réessayer|data-reessayer|groupe-illisible-actions/, raison);
      const admin = rendre(crm.GroupeIllisible, { groupe: 'Acheteurs', href: '/clients', lecture, role: 'admin' as const });
      assert.doesNotMatch(admin, /Réessayer/, raison);
      assert.match(admin, /<a class="bouton bouton-principal" href="\/clients\?vue=sav">/, raison);
    }
    assert.match(rendre(crm.GroupeIllisible, { groupe: 'Acheteurs', href: '/clients', lecture: delai, role: 'admin' as const }), /<a class="bouton bouton-secondaire" href="\/clients\?vue=sav">/);
  });

  it('lien de commande : seulement un n° que /commandes/[numero] sait afficher ; une référence non standard reste du texte', () => {
    for (const [n, href] of [['15400', '/commandes/15400'], ['#15400', '/commandes/15400'], ['1', '/commandes/1']] as const) {
      assert.equal(crm.commandeAffichable(n), true);
      assert.equal(rendre(crm.LienCommande, { numero: n, className: 'code' }), `<a class="code" href="${href}">${n}</a>`);
    }
    // « 14975BIS » : réexpédition de 14975, le lien mène à la commande de base avec la mention.
    assert.equal(rendre(crm.LienCommande, { numero: '14975BIS', className: 'code' }), '<a class="code" href="/commandes/14975">14975BIS</a> <span class="caption secondaire">(réexpédition de la commande)</span>');
    for (const n of ['CMDSORTIEBXRU', 'S-CONSO', '#', '']) {
      assert.equal(crm.commandeAffichable(n), false);
      assert.equal(rendre(crm.LienCommande, { numero: n, className: 'code' }), `<span class="code">${n}</span>`);
    }
  });
});
