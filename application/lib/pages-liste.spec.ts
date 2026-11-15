// Pagination des listes de clientes (lot « Listes ») : tailles permises, nombre de pages, boutons, mémoire des curseurs, chemin vers une page,
// rendu du composant Pagination (balisage réel, react-dom/server) et unités des textes. Aucun appel réseau.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { TAILLE_SEGMENT_MAX } from '../../connectors/shopify.ts';
import { hrefListe, lireEtatListe } from './business.ts';
import type { EtatListe } from './business.ts';
import type { LigneSegment } from './lecture-directe.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';
import {
  SAUTS_MAX, TAILLES_PAGE, TAILLE_PAGE_DEFAUT, boutonsPages, choisirChemin, cleCurseurs, creerMemoire, lirePageNumero, lireTaille, nombrePages, taillesPermises, tailleDernierePage,
} from './pages-liste.ts';
import { LISTES, pageSur, totalGroupe } from './vocabulaire-listes.ts';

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
type PaginationProps = { etat: EtatListe; lue: { page: number; pages: number; suivant: string | null; sautImpossible: boolean; precedentePossible: boolean }; libelle: string };
const { Pagination } = await import(new URL('../components/pagination-liste.tsx', import.meta.url).href) as { Pagination: ComponentType<PaginationProps> };
const rendre = (p: PaginationProps): string => renderToStaticMarkup(createElement(Pagination, p));

describe('tailles de page', () => {
  it(`proposées : celles de ${TAILLES_PAGE.join(', ')} qui tiennent dans la limite de lecture (${TAILLE_SEGMENT_MAX}) ; une limite plus petite en retire`, () => {
    assert.deepEqual(taillesPermises(), TAILLES_PAGE.filter((t) => t <= TAILLE_SEGMENT_MAX));
    assert.ok(taillesPermises().includes(25) && taillesPermises().includes(50));
    assert.deepEqual(taillesPermises(50), [25, 50]);
    assert.deepEqual(taillesPermises(30), [25]);
  });

  it('adresse : taille et page en liste blanche, une valeur hors liste vaut le défaut', () => {
    assert.equal(lireTaille('50'), 50);
    for (const v of ['', '7', '1000', '25 OR 1', '-25', '0x19', 'abc']) assert.equal(lireTaille(v), TAILLE_PAGE_DEFAUT, v);
    assert.equal(lireTaille('100', 50), TAILLE_PAGE_DEFAUT); // au-dessus de la limite : refusée
    assert.equal(lirePageNumero('7'), 7);
    for (const v of ['', '0', '-1', 'x', '1e3', '9999999', '2 OR 1']) assert.equal(lirePageNumero(v), 1, v);
  });

  it('état de la liste : taille et page lues, rejouées par l\'adresse ; défauts omis ; un changement de taille repart de la page 1', () => {
    const e = lireEtatListe({ taille: '50', page: '3', apres: 'abc==' });
    assert.deepEqual([e.taille, e.page, e.apres], [50, 3, 'abc==']);
    const href = hrefListe(e);
    assert.equal(href, '/clients?taille=50&page=3&apres=abc%3D%3D');
    assert.deepEqual(lireEtatListe(Object.fromEntries(new URL(href, 'http://x').searchParams)), e);
    assert.equal(hrefListe(lireEtatListe({ taille: '25', page: '1' })), '/clients');
    assert.deepEqual([lireEtatListe({ taille: '999', page: 'x' }).taille, lireEtatListe({ taille: '999', page: 'x' }).page], [TAILLE_PAGE_DEFAUT, 1]);
  });
});

describe('nombre de pages et boutons', () => {
  it('pages = total ÷ taille arrondi au-dessus, recalculé quand la taille change ; dernière page = le reste', () => {
    assert.equal(nombrePages(840, 25), 34);
    assert.equal(nombrePages(840, 50), 17);
    assert.equal(nombrePages(851, 50), 18);
    assert.equal(nombrePages(0, 25), 1);
    assert.equal(tailleDernierePage(851, 50), 1);
    assert.equal(tailleDernierePage(850, 25), 25); // division juste : une page pleine
    assert.equal(tailleDernierePage(1177, 25), 2);
    assert.equal(tailleDernierePage(0, 25), 25);
  });

  it('boutons : Première et Précédente éteints en page 1 ; Suivante et Dernière éteints en dernière page ; une seule page : tout éteint', () => {
    assert.deepEqual(boutonsPages(1, 5), { premiere: false, precedente: false, suivante: true, derniere: true });
    assert.deepEqual(boutonsPages(3, 5), { premiere: true, precedente: true, suivante: true, derniere: true });
    assert.deepEqual(boutonsPages(5, 5), { premiere: true, precedente: true, suivante: false, derniere: false });
    assert.deepEqual(boutonsPages(1, 1), { premiere: false, precedente: false, suivante: false, derniere: false });
  });
});

describe('mémoire des curseurs', () => {
  const cle = cleCurseurs({ segment: 'acheteurs', filtres: { depenseMin: 100, commandesMin: 2 }, tri: 'depense', inverse: true, taille: 50 });

  it('la clé change avec le segment, les filtres, le tri, le sens et la taille, pas avec l\'ordre des filtres', () => {
    assert.equal(cle, cleCurseurs({ segment: 'acheteurs', filtres: { commandesMin: 2, depenseMin: 100 }, tri: 'depense', inverse: true, taille: 50 }));
    const base = { segment: 'acheteurs', filtres: { depenseMin: 100, commandesMin: 2 }, tri: 'depense', inverse: true, taille: 50 };
    for (const autre of [{ segment: 'pros' }, { filtres: { depenseMin: 101, commandesMin: 2 } }, { tri: 'commandes' }, { inverse: false }, { taille: 25 }]) {
      assert.notEqual(cleCurseurs({ ...base, ...autre }), cle, JSON.stringify(autre));
    }
  });

  it('retrouve le curseur d\'une page vue et la plus proche page connue avant la page voulue ; la page 1 n\'a pas de curseur', () => {
    const m = creerMemoire();
    assert.deepEqual(m.plusProche(cle, 9), { page: 1, curseur: null });
    m.noter(cle, 3, 'c3');
    m.noter(cle, 6, 'c6');
    m.noter(cle, 1, 'ignoré'); // la page 1 n'a jamais de curseur
    assert.equal(m.lire(cle, 3), 'c3');
    assert.equal(m.lire(cle, 4), undefined);
    assert.deepEqual(m.plusProche(cle, 5), { page: 3, curseur: 'c3' });
    assert.deepEqual(m.plusProche(cle, 9), { page: 6, curseur: 'c6' });
    assert.deepEqual(m.plusProche(cle, 2), { page: 1, curseur: null });
    assert.equal(m.lire('autre|clé', 3), undefined);
  });

  it('durée de vie courte et taille bornée : un curseur périmé est oublié, les plus anciennes clés partent', () => {
    let t = 0;
    const m = creerMemoire({ ttlMs: 1000, clesMax: 2, pagesMax: 5, horloge: () => t });
    m.noter('a', 2, 'ca');
    t = 999;
    assert.equal(m.lire('a', 2), 'ca');
    t = 1000;
    assert.equal(m.lire('a', 2), undefined);
    m.noter('b', 2, 'cb');
    m.noter('c', 2, 'cc');
    m.noter('d', 2, 'cd');
    assert.equal(m.lire('b', 2), undefined, 'au-delà de 2 clés, la plus ancienne part');
    assert.equal(m.lire('d', 2), 'cd');
    m.noter('d', 6, 'trop loin'); // au-delà de pagesMax
    assert.equal(m.lire('d', 6), undefined);
  });
});

describe('mémoire des curseurs : durée glissante', () => {
  it('chaque curseur noté prolonge la clé : une navigation qui continue ne perd pas ses pages au bout de 10 minutes', () => {
    let t = 0;
    const m = creerMemoire({ horloge: () => t });
    m.noter('k', 2, 'a');
    t = 9 * 60_000;
    m.noter('k', 3, 'b');
    t = 10 * 60_000 + 1;
    assert.equal(m.lire('k', 3), 'b');
    assert.equal(m.lire('k', 2), 'a');
    t = 20 * 60_000 + 2; // plus rien noté depuis 10 minutes : la clé expire
    assert.equal(m.lire('k', 3), undefined);
  });
});

describe('chemin vers une page dont le curseur est inconnu', () => {
  it('avance depuis la plus proche page connue quand c\'est court ; recule depuis la fin quand c\'est plus court', () => {
    assert.deepEqual(choisirChemin(3, 34, { page: 1, curseur: null }), { mode: 'avant', page: 3, curseur: null, sauts: 2 });
    assert.deepEqual(choisirChemin(3, 34, { page: 2, curseur: 'c2' }), { mode: 'avant', page: 3, curseur: 'c2', sauts: 1 });
    assert.deepEqual(choisirChemin(34, 34, { page: 1, curseur: null }), { mode: 'arriere', page: 34, sauts: 0 }); // Dernière : tri inversé, aucun saut
    assert.deepEqual(choisirChemin(33, 34, { page: 1, curseur: null }), { mode: 'arriere', page: 33, sauts: 1 });
  });

  it(`au-delà de ${SAUTS_MAX} sauts dans les deux sens : impossible, la plus proche page connue est rendue ; jamais de parcours sans borne`, () => {
    assert.deepEqual(choisirChemin(17, 34, { page: 4, curseur: 'c4' }), { mode: 'impossible', page: 4, curseur: 'c4' });
    assert.deepEqual(choisirChemin(17, 34, { page: 1, curseur: null }), { mode: 'impossible', page: 1, curseur: null });
  });

  it('page hors du nombre de pages : ramenée à la dernière', () => {
    assert.deepEqual(choisirChemin(99, 34, { page: 1, curseur: null }), { mode: 'arriere', page: 34, sauts: 0 });
  });
});

describe('Pagination : balisage rendu', () => {
  const etat = lireEtatListe({ segment: 'fideles', tri: 'commandes', taille: '50', page: '3' });
  const lue = { page: 3, pages: 17, suivant: 'curseur4==', sautImpossible: false, precedentePossible: true };

  it('« Page 3 sur 17 », quatre boutons actifs avec leurs adresses (Suivante porte son curseur), taille courante marquée', () => {
    const h = rendre({ etat, lue, libelle: 'Pages du carnet' });
    assert.match(h, />Page 3 sur 17</);
    assert.match(h, /href="\/clients\?segment=fideles&amp;tri=commandes&amp;taille=50"[^>]*>Première</);
    assert.match(h, /href="\/clients\?segment=fideles&amp;tri=commandes&amp;taille=50&amp;page=2"[^>]*>Précédente</);
    assert.match(h, /href="\/clients\?segment=fideles&amp;tri=commandes&amp;taille=50&amp;page=4&amp;apres=curseur4%3D%3D"[^>]*>Suivante</);
    assert.match(h, /href="\/clients\?segment=fideles&amp;tri=commandes&amp;taille=50&amp;page=17"[^>]*>Dernière</);
    assert.doesNotMatch(h, /disabled/);
    assert.match(h, /data-taille="50" aria-current="true"/);
    assert.doesNotMatch(h, /data-taille="25" aria-current/);
  });

  it('changer la taille repart de la page 1, sans curseur, en gardant segment, tri et filtres', () => {
    const h = rendre({ etat: { ...etat, apres: 'vieux==' }, lue, libelle: 'Pages' });
    const lien = /href="([^"]*)"/.exec(/<a [^>]*data-taille="25"[^>]*>/.exec(h)?.[0] ?? "")?.[1];
    assert.equal(lien, '/clients?segment=fideles&amp;tri=commandes');
  });

  it('première page : Première et Précédente désactivées ; dernière : Suivante et Dernière ; une seule page : toutes', () => {
    const premiere = rendre({ etat: lireEtatListe({}), lue: { page: 1, pages: 4, suivant: 'c2', sautImpossible: false, precedentePossible: true }, libelle: 'P' });
    assert.match(premiere, /<button[^>]*disabled[^>]*>Première</);
    assert.match(premiere, /<button[^>]*disabled[^>]*>Précédente</);
    assert.match(premiere, /<a [^>]*>Suivante</);
    const derniere = rendre({ etat: lireEtatListe({ page: '4' }), lue: { page: 4, pages: 4, suivant: null, sautImpossible: false, precedentePossible: true }, libelle: 'P' });
    assert.match(derniere, /<button[^>]*disabled[^>]*>Suivante</);
    assert.match(derniere, /<button[^>]*disabled[^>]*>Dernière</);
    assert.match(derniere, /<a [^>]*>Première</);
    const seule = rendre({ etat: lireEtatListe({}), lue: { page: 1, pages: 1, suivant: null, sautImpossible: false, precedentePossible: true }, libelle: 'P' });
    assert.equal(seule.match(/<button[^>]*disabled/g)?.length, 4);
  });

  it('saut impossible : la phrase simple est dite', () => {
    assert.match(rendre({ etat, lue: { ...lue, sautImpossible: true }, libelle: 'P' }), /data-saut-impossible/);
    assert.doesNotMatch(rendre({ etat, lue, libelle: 'P' }), /data-saut-impossible/);
  });

  it('Précédente hors de portée : bouton désactivé (pas de lien) et phrase dite ; les autres boutons restent', () => {
    const h = rendre({ etat, lue: { ...lue, precedentePossible: false }, libelle: 'P' });
    assert.match(h, /data-precedente-impossible/);
    assert.match(h, /<button[^>]*disabled[^>]*>Précédente<\/button>/);
    assert.doesNotMatch(h, /<a[^>]*>Précédente<\/a>/);
    assert.match(h, /<a[^>]*>Suivante<\/a>/);
    assert.doesNotMatch(rendre({ etat, lue, libelle: 'P' }), /data-precedente-impossible/);
  });
});

describe('textes : unités et mots de l\'équipe', () => {
  it('chaque mesure porte son unité ; titres de Mes chiffres avec l\'unité ; total du groupe', () => {
    assert.equal(LISTES.colCommandes, 'Commandes (nombre)');
    assert.equal(LISTES.colDepense, 'Dépensé (total TTC)');
    assert.equal(LISTES.colPanier, 'Panier moyen (TTC)');
    assert.equal(LISTES.topCa, 'Dix meilleurs clients par chiffre d’affaires (total dépensé TTC)');
    assert.equal(LISTES.topVolume, 'Dix meilleurs clients par volume de commandes (nombre de commandes)');
    assert.equal(totalGroupe(840), '840 clientes dans ce groupe');
    assert.equal(totalGroupe(1), '1 cliente dans ce groupe');
    assert.equal(pageSur(2, 34), 'Page 2 sur 34');
  });

  it('aucun mot interdit à l\'équipe dans les textes affichés au carnet', () => {
    const textes = [LISTES.colCommandes, LISTES.colDepense, LISTES.colPanier, LISTES.colDerniere, LISTES.sautImpossible, LISTES.pageVide, LISTES.parPage, totalGroupe(12), pageSur(1, 2)];
    for (const t of textes) assert.deepEqual(trouverMotsInterdits(t), [], t);
  });
});

// ---------- Mes chiffres : meilleurs clients ----------

type TopProps = { lignes: LigneSegment[]; tri: 'commandes' | 'depense'; titre: string };
const { TopClients } = await import(new URL('../components/top-clients.tsx', import.meta.url).href) as { TopClients: ComponentType<TopProps> };
const ligne = (id: string, commandes: number | null, montant: string | null, panier: number | null): LigneSegment => ({
  id, nom: `Prenom-${id}`, empreinte: null, commandes, depense: montant === null ? null : { montant, devise: 'EUR' }, panier, derniereCommande: null, creeLe: null,
});

describe('Mes chiffres : tableau des meilleurs clients', () => {
  const lignes = [ligne('1', 38, '2551.00', 6713), ligne('2', 5, '900.00', 18000), ligne('3', null, null, null)];

  it('colonnes avec unité et panier moyen ; seule la colonne du tri porte aria-sort et l\'encre ; panier inconnu dit « inconnu », jamais inventé', () => {
    const h = renderToStaticMarkup(createElement(TopClients, { lignes, tri: 'commandes', titre: LISTES.topVolume }));
    for (const t of [LISTES.colCommandes, LISTES.colDepense, LISTES.colPanier]) assert.ok(h.includes(`>${t}</th>`), t);
    assert.match(h, /<th class="nombre tri-actif" aria-sort="descending">Commandes \(nombre\)<\/th>/);
    assert.equal(h.match(/aria-sort/g)?.length, 1);
    assert.match(h, /<th class="nombre">Dépensé \(total TTC\)<\/th>/);
    assert.match(h, /data-valeur="commandes"[^>]*>38</);
    assert.match(h, /class="nombre" data-valeur="panier">67,13[^<]*€</);
    assert.match(h, /data-client="3"[\s\S]*data-valeur="panier"><span class="vide">inconnu<\/span>/);
    const ca = renderToStaticMarkup(createElement(TopClients, { lignes, tri: 'depense', titre: LISTES.topCa }));
    assert.match(ca, /<th class="nombre tri-actif" aria-sort="descending">Dépensé \(total TTC\)<\/th>/);
    assert.match(ca, /<th class="nombre">Commandes \(nombre\)<\/th>/);
  });

  it('« Voir toute la liste » mène à /clients avec le même tri (décroissant), un lien par tableau', () => {
    const vol = renderToStaticMarkup(createElement(TopClients, { lignes, tri: 'commandes', titre: 't' }));
    assert.match(vol, /<p class="lien-liste" data-voir-toute="commandes"><a href="\/clients\?tri=commandes">Voir toute la liste<\/a><\/p>/);
    const ca = renderToStaticMarkup(createElement(TopClients, { lignes, tri: 'depense', titre: 't' }));
    assert.match(ca, /data-voir-toute="depense"><a href="\/clients">Voir toute la liste</); // le tri par dépensé est le défaut de la liste
  });
});
