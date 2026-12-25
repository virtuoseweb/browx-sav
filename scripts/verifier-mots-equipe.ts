// Garde des mots de l'équipe (docs/ux-equipe.md §6, « Le test des mots interdits », lot U0) : charge les pages de l'équipe en rôle équipe, lit le
// HTML rendu CÔTÉ SERVEUR (scripts et styles retirés : la charge RSC doublerait chaque texte), et cherche les mots interdits (application/lib/mots-equipe.ts)
// dans le texte visible, les attributs `title`, `aria-label`, `placeholder` et `alt`, et le `<title>`. Il échoue aussi si un bloc « Détails techniques »
// est présent : il est réservé à l'administration, même replié.
//
// Deux zones, jugées à part : la COQUILLE (tout ce qui est hors de `main#contenu` : menu, barre du haut, état) et la PAGE (`main#contenu`, plus
// le `<title>`). La liste « en attente » nomme les zones et routes pas encore refaites : leurs mots sont rapportés mais n'échouent pas. Elle doit rétrécir
// à chaque lot (U1 la coquille, U3 `/`, U4 les demandes, U5 les clientes et la commande, U6 les chiffres et `/emails`, U7 les réglages et les réponses types ;
// U8 la vide). Une entrée devenue propre fait ÉCHOUER le script : elle doit sortir de la liste, sinon la liste ne rétrécit jamais.
//
// Usage (jamais d'écriture : des GET seulement) :
//   node scripts/verifier-mots-equipe.ts --base http://127.0.0.1:3193 --adresse equipe@example.test      (AUTH_SECRET dans l'environnement)
//   node scripts/verifier-mots-equipe.ts --base … --cookie "authjs.session-token=…"                      (ou VERIF_COOKIE)
//   --sans-attente            ignore la liste « en attente » : tout mot trouvé échoue (la preuve que la garde mord)
//   --seulement /,/dossiers   ne charge que ces routes (la coquille se juge sur celles-là)
//   --exemple '/clients/shopify/[id]=/clients/shopify/123'   chemin réel d'une route dynamique sans lien trouvé (répétable)
//   --fichier page.html       juge un fichier HTML local (zones coquille et page), sans réseau
// Code de sortie : 0 tout est propre ou en attente, 1 un mot interdit, un « Détails techniques », une route absente ou une entrée périmée, 2 usage.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { parse } from 'parse5';
import type { DefaultTreeAdapterMap } from 'parse5';
import { trouverMotsInterdits } from '../application/lib/mots-equipe.ts';
import type { MotTrouve } from '../application/lib/mots-equipe.ts';

type Noeud = DefaultTreeAdapterMap['node'];

// --- Routes de l'équipe (§2) ---

export interface RouteEquipe {
  // Nom de la route dans la liste « en attente » et dans le rapport (`/dossiers/[id]` pour une route dynamique).
  nom: string;
  // Route dynamique : le chemin réel est le premier lien d'une page déjà chargée qui correspond à ce motif.
  lien?: RegExp;
}

export const ROUTES: readonly RouteEquipe[] = [
  { nom: '/' },
  { nom: '/dossiers' },
  { nom: '/dossiers/[id]', lien: /^\/dossiers\/\d+$/ },
  { nom: '/clients' },
  { nom: '/clients/shopify/[id]', lien: /^\/clients\/shopify\/[^/?#]+$/ },
  { nom: '/clients/[empreinte]', lien: /^\/clients\/(?!shopify(?:\/|$))[^/?#]+$/ },
  { nom: '/commandes/[numero]', lien: /^\/commandes\/[^/?#]+$/ },
  { nom: '/business' },
  { nom: '/emails' },
  { nom: '/modeles' },
  { nom: '/modeles/[code]', lien: /^\/modeles\/[^/?#]+$/ },
  { nom: '/reglages' },
  { nom: '/journal' },
  { nom: '/synthese' },
  { nom: '/remboursements' },
  { nom: '/connaissance' },
  { nom: '/connaissance/nouvelle' },
  { nom: '/connaissance/[id]', lien: /^\/connaissance\/\d+$/ },
  { nom: '/colis-revenus' },
  { nom: '/stocks' },
];

export const COQUILLE = 'coquille';

// Liste « en attente » : ce qui n'est pas encore refait. Vide depuis U8 (porte finale) : toutes les routes de l'équipe et la coquille sont jugées,
// en marche comme en pause. Une entrée ajoutée ici redevient une dette : elle doit nommer son lot et en sortir à ce lot.
export const EN_ATTENTE: readonly string[] = [
];

// --- Extraction du HTML rendu ---

export type Source = 'texte' | 'title' | 'aria-label' | 'placeholder' | 'alt' | '<title>';
export interface Fragment { zone: 'coquille' | 'page'; source: Source; texte: string }
// `texteBrowX` : porteurs de `data-texte-brow-x` (lot U7). `editables` : champs éditables de la page (textarea, zone contenteditable), dont le texte n'est pas
// lu ; `autres` : tout autre porteur (élément non éditable, ou dans la coquille), lu normalement et refusé par controleTexteBrowX.
// `texteCliente` : porteurs de `data-texte-cliente` (texte écrit par une cliente : sa conversation, l'extrait d'Aujourd'hui). Dans la page, leur texte
// n'est pas lu (il n'est pas le vocabulaire de l'application et ne se réécrit pas) ; dans la coquille, il est lu et compté pour échouer.
export interface Extraction {
  fragments: Fragment[]; liens: string[]; contenu: boolean; texteBrowX: { editables: number; autres: number }; texteCliente: { page: number; coquille: number };
}

const ATTRIBUTS: readonly Source[] = ['title', 'aria-label', 'placeholder', 'alt'];
const IGNORES = new Set(['script', 'style']);

const enfants = (n: Noeud): Noeud[] => {
  const c: Noeud[] = 'childNodes' in n ? [...n.childNodes] : [];
  // Contenu d'un <template> : le HTML en flux de Next y garde les parties suspendues, qui deviennent le texte réel de la page.
  if ('content' in n) c.push(...n.content.childNodes);
  return c;
};

export function extraire(html: string): Extraction {
  // Fragments et liens rangés dans l'ordre du document à la fin (une partie différée, plus bas, est visitée après les autres).
  const fragments: Array<{ f: Fragment; o: number }> = [];
  const liens: Array<{ href: string; o: number }> = [];
  let contenu = false;
  const texteBrowX = { editables: 0, autres: 0 };
  const texteCliente = { page: 0, coquille: 0 };
  const racine = parse(html);
  const ordre = new Map<Noeud, number>();
  const numeroter = (n: Noeud) => { ordre.set(n, ordre.size); for (const e of enfants(n)) numeroter(e); };
  numeroter(racine);
  // Rendu en flux de Next : une partie suspendue arrive APRÈS la page, dans un `<div hidden id="S:n">` posé en fin de `<body>`, et un script la déplace à
  // l'endroit du `<template id="B:n">` (ou `P:n`) laissé dans la page ; `n` est en hexadécimal (`B:a` après neuf parties). Les scripts étant retirés, on rattache le contenu de `S:n` à la zone de son
  // emplacement : sans cela, tout le texte des parties suspendues de la page compterait pour la coquille, et la page paraîtrait vide.
  const zoneDeEmplacement = new Map<string, Fragment['zone']>();
  // Lot U1 : une partie suspendue IMBRIQUÉE (son emplacement est dans une autre partie suspendue) peut arriver avant celle qui porte son emplacement ;
  // jugée tout de suite, elle tombait dans la zone par défaut (la coquille), au gré de l'ordre du flux. Elle est différée jusqu'à ce que son
  // emplacement soit vu ; une partie dont l'emplacement n'apparaît jamais garde la zone de son parent, comme avant.
  const differes: Array<{ noeud: Noeud; zone: Fragment['zone']; numero: string }> = [];
  const forces = new Set<Noeud>();
  let courant = 0;
  const ajouter = (zone: Fragment['zone'], source: Source, brut: string | undefined) => {
    const texte = (brut ?? '').replace(/\s+/g, ' ').trim();
    if (texte !== '') fragments.push({ f: { zone, source, texte }, o: courant });
  };
  const visiter = (n: Noeud, zone: Fragment['zone']) => {
    courant = ordre.get(n) ?? courant;
    if (n.nodeName === '#text') { ajouter(zone, 'texte', (n as { value: string }).value); return; }
    if (!('tagName' in n)) { for (const e of enfants(n)) visiter(e, zone); return; }
    const balise = n.tagName.toLowerCase();
    if (IGNORES.has(balise)) return;
    const attr = (nom: string) => n.attrs.find((a) => a.name === nom)?.value;
    if (balise === 'head') {
      // Dans l'en-tête, seul le <title> compte (ni meta, ni link, ni feuilles de style).
      const titre = n.childNodes.find((c) => 'tagName' in c && c.tagName === 'title');
      if (titre) ajouter('page', '<title>', enfants(titre).map((t) => (t as { value?: string }).value ?? '').join(''));
      return;
    }
    let zoneEnfants = zone;
    const id = attr('id');
    const numero = id === undefined ? null : /^[BPS]:([0-9a-f]+)$/.exec(id)?.[1] ?? null;
    if (numero !== null && balise === 'template') zoneDeEmplacement.set(numero, zone);
    // Une partie suspendue dans un tableau arrive en `<table hidden><tbody id="S:n">` ou `<tr id="S:n">` (emplacement `P:n` dans le tbody) :
    // tout élément `S:n` autre qu'un <template> se rattache, pas seulement le `<div hidden>` (lot U1, /dossiers).
    if (numero !== null && balise !== 'template' && id?.startsWith('S:') && (balise !== 'div' || attr('hidden') !== undefined)) {
      if (!zoneDeEmplacement.has(numero) && !forces.has(n)) { differes.push({ noeud: n, zone, numero }); return; }
      zoneEnfants = zoneDeEmplacement.get(numero) ?? zone;
    }
    if (balise === 'main' && attr('id') === 'contenu') { zoneEnfants = 'page'; contenu = true; }
    for (const source of ATTRIBUTS) ajouter(zoneEnfants, source, attr(source));
    // Lot U7 : le texte d'une réponse type écrite par Brow.X, dans son champ éditable, n'est pas le vocabulaire de l'application (il parle de « dossier »
    // et de « passage du livreur » à la cliente). Ses attributs restent lus ; tout autre porteur est lu et compté pour échouer.
    if (attr('data-texte-brow-x') !== undefined) {
      const ce = attr('contenteditable');
      const editable = balise === 'textarea' || (ce !== undefined && ce !== 'false');
      if (editable && zoneEnfants === 'page') { texteBrowX.editables += 1; return; }
      texteBrowX.autres += 1;
    }
    if (attr('data-texte-cliente') !== undefined) {
      if (zoneEnfants === 'page') { texteCliente.page += 1; return; }
      texteCliente.coquille += 1;
    }
    const href = attr('href');
    if (balise === 'a' && href !== undefined) liens.push({ href, o: courant });
    for (const e of enfants(n)) visiter(e, zoneEnfants);
  };
  visiter(racine, 'coquille');
  for (let reste = differes.splice(0); reste.length > 0;) {
    const prets = reste.filter((d) => zoneDeEmplacement.has(d.numero));
    const suite = prets.length > 0 ? prets : reste; // plus aucun emplacement à venir : zone du parent
    if (prets.length === 0) for (const d of reste) forces.add(d.noeud);
    for (const d of suite) visiter(d.noeud, d.zone);
    reste = [...reste.filter((d) => !suite.includes(d)), ...differes.splice(0)];
  }
  const rang = <T extends { o: number }>(a: T[]) => a.sort((x, y) => x.o - y.o);
  return { fragments: rang(fragments).map((x) => x.f), liens: rang(liens).map((x) => x.href), contenu, texteBrowX, texteCliente };
}

// Lot U7 : l'exemption du texte de Brow.X ne vaut que pour un seul champ éditable, sur la page d'une réponse type. Rend la raison de l'échec, ou null.
export const ROUTE_TEXTE_BROW_X = '/modeles/[code]';
export function controleTexteBrowX(nom: string, e: Extraction): string | null {
  const { editables, autres } = e.texteBrowX;
  if (e.texteCliente.coquille > 0) return `texte de cliente dans la coquille (${e.texteCliente.coquille})`;
  if (autres > 0) return `texte de Brow.X hors d'un champ éditable de la page (${autres})`;
  if (editables > 0 && nom !== ROUTE_TEXTE_BROW_X) return `texte de Brow.X ignoré hors de ${ROUTE_TEXTE_BROW_X}`;
  if (editables > 1) return `texte de Brow.X : ${editables} champs, un seul permis`;
  return null;
}

export interface Trouvaille extends MotTrouve { zone: Fragment['zone']; source: Source }

// Le bloc « Détails techniques » : texte du titre, accents et casse ignorés. Réservé à l'administration, même replié (`<details>` fermé).
export const DETAILS_TECHNIQUES = /details\s+techniques/;
const sansAccent = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export interface PageLue { trouvailles: Trouvaille[]; detailsTechniques: boolean }
export function chercher(e: Extraction, zone: Fragment['zone']): PageLue {
  const trouvailles: Trouvaille[] = [];
  let detailsTechniques = false;
  for (const f of e.fragments.filter((x) => x.zone === zone)) {
    if (DETAILS_TECHNIQUES.test(sansAccent(f.texte))) detailsTechniques = true;
    for (const m of trouverMotsInterdits(f.texte)) trouvailles.push({ ...m, zone, source: f.source });
  }
  return { trouvailles, detailsTechniques };
}

// --- Jugement ---

export interface Mesure {
  // `coquille` ou le nom d'une route.
  nom: string;
  // Code HTTP, ou null pour une route dynamique sans exemple, ou une redirection (statut 3xx).
  statut: number | null;
  trouvailles: Trouvaille[];
  detailsTechniques: boolean;
  note?: string;
  // Lot U7 : exemption du texte de Brow.X mal employée (controleTexteBrowX) : échec.
  texteBrowX?: string | null;
}
export interface Verdict { echecs: string[]; toleres: string[]; propres: string[] }

const violation = (m: Mesure) => m.trouvailles.length > 0 || m.detailsTechniques || Boolean(m.texteBrowX);

export function juger(mesures: readonly Mesure[], enAttente: ReadonlySet<string>): Verdict {
  const v: Verdict = { echecs: [], toleres: [], propres: [] };
  for (const m of mesures) {
    const attendue = enAttente.has(m.nom);
    const mots = new Set(m.trouvailles.map((t) => t.mot.toLowerCase()));
    const detail = `${mots.size} mot${mots.size > 1 ? 's' : ''} interdit${mots.size > 1 ? 's' : ''}${m.detailsTechniques ? ', « Détails techniques » présent' : ''}${m.texteBrowX ? `, ${m.texteBrowX}` : ''}`;
    if (m.nom !== COQUILLE && m.statut !== 200) {
      // Route non chargée : absente (404), redirigée (la session ne passe pas) ou sans exemple. Tolérée seulement en attente.
      (attendue ? v.toleres : v.echecs).push(`${m.nom} : ${m.note ?? `statut ${m.statut}`}${attendue ? ' (en attente)' : ''}`);
      continue;
    }
    if (violation(m)) (attendue ? v.toleres : v.echecs).push(`${m.nom} : ${detail}${attendue ? ' (en attente)' : ''}`);
    else if (attendue) v.echecs.push(`${m.nom} : propre, à retirer de la liste « en attente »`);
    else v.propres.push(m.nom);
  }
  return v;
}

// --- Réseau ---

export interface Options { exemples: Map<string, string>; base: string; cookie: string; enAttente: Set<string>; sansAttente: boolean; seulement: string[] | null; fichier: string | null }

const valeur = (argv: string[], nom: string): string | undefined => { const i = argv.indexOf(nom); return i >= 0 ? argv[i + 1] : undefined; };

function lireOptions(argv: string[], env: NodeJS.ProcessEnv): Options {
  const val = (nom: string) => valeur(argv, nom);
    const sansAttente = argv.includes('--sans-attente');
  const fichier = val('--fichier') ?? null;
  const base = (val('--base') ?? env.VERIF_BASE ?? '').replace(/\/$/, '');
  if (fichier === null && base === '') usage('--base requis (ex. http://127.0.0.1:3193)');
  const exemples = new Map<string, string>();
  argv.forEach((a, i) => {
    if (a !== '--exemple') return;
    const [nom, chemin] = (argv[i + 1] ?? '').split('=');
    if (nom === undefined || chemin === undefined || !chemin.startsWith('/')) usage('--exemple attend « /route/[id]=/route/123 »');
    exemples.set(nom, chemin);
  });
  return {
    exemples, base, cookie: val('--cookie') ?? env.VERIF_COOKIE ?? '', sansAttente, fichier,
    enAttente: new Set(sansAttente ? [] : EN_ATTENTE), seulement: val('--seulement')?.split(',').map((s) => s.trim()) ?? null,
  };
}
function usage(message: string): never {
  console.error(`verifier-mots-equipe : ${message}`);
  process.exit(2);
}

// Cookie de session d'un compte de l'équipe, forgé avec le secret de l'environnement (jamais lu dans un fichier, jamais affiché).
async function cookieDe(adresse: string, env: NodeJS.ProcessEnv, nom: string): Promise<string> {
  if (!env.AUTH_SECRET) usage('AUTH_SECRET absent de l\'environnement : donnez --cookie ou VERIF_COOKIE');
  const exiger = createRequire(new URL('../application/', import.meta.url));
  const { encode } = exiger('next-auth/jwt') as { encode: (p: { token: object; secret: string; salt: string; maxAge: number }) => Promise<string> };
  const jeton = await encode({ token: { email: adresse, name: 'essai', sub: adresse }, secret: env.AUTH_SECRET, salt: nom, maxAge: 3600 });
  return `${nom}=${jeton}`;
}

// Une redirection vers une autre page du site (307 de /clients/[empreinte] vers la fiche Shopify, §3.5) est suivie, trois fois au plus, et la
// page d'arrivée est jugée. Une redirection vers la connexion, vers l'accueil depuis une autre route (garde de rôle) ou hors du site reste un statut 3xx.
export function cibleSuivie(base: string, chemin: string, location: string | null): string | null {
  if (location === null) return null;
  let u: URL;
  try { u = new URL(location, base + chemin); } catch { return null; }
  if (u.origin !== new URL(base).origin) return null;
  if (u.pathname.startsWith('/connexion') || (u.pathname === '/' && chemin !== '/')) return null;
  return u.pathname + u.search;
}

async function charger(base: string, chemin: string, cookie: string): Promise<{ statut: number; html: string }> {
  let courant = chemin;
  for (let saut = 0; ; saut++) {
    const r = await fetch(base + courant, { headers: { cookie }, redirect: 'manual' });
    const suivant = r.status >= 300 && r.status < 400 && saut < 3 ? cibleSuivie(base, courant, r.headers.get('location')) : null;
    if (suivant === null) return { statut: r.status, html: r.status === 200 ? await r.text() : '' };
    courant = suivant;
  }
}

export async function verifier(o: Options): Promise<{ mesures: Mesure[]; verdict: Verdict }> {
  const mesures: Mesure[] = [];
  const coquille: Trouvaille[] = [];
  let coquilleDetails = false;
  let coquilleLue = false;
  const liens: string[] = [];
  const vus = new Set<string>();
  const routes = ROUTES.filter((r) => o.seulement === null || o.seulement.includes(r.nom));
  // Les routes fixes d'abord : leurs liens donnent les exemples des routes dynamiques.
  for (const r of [...routes.filter((x) => !x.lien), ...routes.filter((x) => x.lien)]) {
    let chemin = r.nom;
    if (r.lien) {
      const lien = o.exemples.get(r.nom) ?? liens.find((l) => r.lien!.test(l));
      if (lien === undefined) { mesures.push({ nom: r.nom, statut: null, trouvailles: [], detailsTechniques: false, note: 'aucun exemple trouvé dans les pages chargées' }); continue; }
      chemin = lien;
    }
    const { statut, html } = await charger(o.base, chemin, o.cookie);
    if (statut !== 200) { mesures.push({ nom: r.nom, statut, trouvailles: [], detailsTechniques: false, note: statut >= 300 && statut < 400 ? 'redirigée (session refusée ?)' : undefined }); continue; }
    const e = extraire(html);
    if (!e.contenu) { mesures.push({ nom: r.nom, statut: null, trouvailles: [], detailsTechniques: false, note: 'pas de main#contenu : ce n\'est pas une page de l\'application' }); continue; }
    for (const l of e.liens) if (!vus.has(l)) { vus.add(l); liens.push(l); }
    const page = chercher(e, 'page');
    mesures.push({ nom: r.nom, statut, trouvailles: page.trouvailles, detailsTechniques: page.detailsTechniques, texteBrowX: controleTexteBrowX(r.nom, e) });
    const c = chercher(e, 'coquille');
    coquilleLue = true;
    coquilleDetails ||= c.detailsTechniques;
    for (const t of c.trouvailles) if (!coquille.some((x) => x.source === t.source && x.extrait === t.extrait && x.mot === t.mot)) coquille.push(t);
  }
  if (coquilleLue) mesures.unshift({ nom: COQUILLE, statut: 200, trouvailles: coquille, detailsTechniques: coquilleDetails });
  return { mesures, verdict: juger(mesures, o.enAttente) };
}

// --- Rapport ---

export function rapport(mesures: readonly Mesure[]): string[] {
  const lignes: string[] = [];
  for (const m of mesures) {
    if (m.statut !== 200 && m.nom !== COQUILLE) { lignes.push(`  ${m.nom} : NON LUE (${m.note ?? `statut ${m.statut}`})`); continue; }
    if (m.trouvailles.length === 0 && !m.detailsTechniques && !m.texteBrowX) { lignes.push(`  ${m.nom} : aucun mot interdit`); continue; }
    if (m.texteBrowX) lignes.push(`  ${m.nom} : ${m.texteBrowX}`);
    lignes.push(`  ${m.nom} : ${m.trouvailles.length} occurrence${m.trouvailles.length > 1 ? 's' : ''}${m.detailsTechniques ? ', bloc « Détails techniques » présent' : ''}`);
    const parMot = new Map<string, { n: number; exemple: Trouvaille }>();
    for (const t of m.trouvailles) {
      const cle = `${t.source}\u0000${t.mot.toLowerCase()}`;
      const p = parMot.get(cle);
      if (p) p.n += 1; else parMot.set(cle, { n: 1, exemple: t });
    }
    for (const { n, exemple } of parMot.values()) lignes.push(`      ${exemple.source} « ${exemple.mot} » x${n} : …${exemple.extrait}…`);
  }
  return lignes;
}

async function principal(): Promise<void> {
  const argv = process.argv.slice(2);
  const o = lireOptions(argv, process.env);
  let mesures: Mesure[];
  let verdict: Verdict;
  if (o.fichier !== null) {
    const e = extraire(readFileSync(o.fichier, 'utf8'));
    const c = chercher(e, 'coquille');
    const p = chercher(e, 'page');
    mesures = [
      { nom: COQUILLE, statut: 200, trouvailles: c.trouvailles, detailsTechniques: c.detailsTechniques },
      { nom: o.fichier, statut: e.contenu ? 200 : null, trouvailles: p.trouvailles, detailsTechniques: p.detailsTechniques, note: 'pas de main#contenu', texteBrowX: controleTexteBrowX(o.fichier, e) },
    ];
    verdict = juger(mesures, o.enAttente);
  } else {
    const adresse = valeur(argv, '--adresse');
    if (o.cookie === '') {
      if (adresse === undefined) usage('--adresse (et AUTH_SECRET), ou --cookie, requis');
      o.cookie = await cookieDe(adresse, process.env, valeur(argv, '--cookie-nom') ?? 'authjs.session-token');
    }
    ({ mesures, verdict } = await verifier(o));
  }
  console.log(`Mots de l'équipe${o.sansAttente ? ' (sans liste « en attente »)' : ''} :`);
  for (const l of rapport(mesures)) console.log(l);
  console.log(`\npropres : ${verdict.propres.length} · en attente (toléré) : ${verdict.toleres.length} · échecs : ${verdict.echecs.length}`);
  for (const e of verdict.echecs) console.log(`ÉCHEC ${e}`);
  process.exit(verdict.echecs.length > 0 ? 1 : 0);
}

if (import.meta.main) await principal();
