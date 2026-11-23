// Faits de la demande (lot « faits de la demande », directives de Simon du 2026-11-23 : « les infos sont dans le contenu (message) du client ou demandé
// le cas échéant » ; « sa doit correctement être lu et analyser/trier/interpréter par l'agent IA (moteur IA) de l'app »).
// Une seule extraction sur TOUS les messages de la cliente du fil (formulaire ou e-mail libre, signature comprise) : n° de commande, e-mail cité,
// téléphone, code postal, n° de suivi, nom, indicatif de pays. Chaque fait porte sa source (champ du formulaire, texte, signature, en-tête, IA).
// Deux lectures : le classifieur B déjà appelé (core/classifieurs.ts, champ `faits`, sur l'unité seulement) et les extracteurs déterministes du dépôt
// (core/route/numero.ts, motifs de core/anonymize.ts, champs de eval/extract.ts parserFormulaire), qui servent de contrôle et de second avis.
// Un fait de l'IA n'est retenu que si son extrait se retrouve mot pour mot dans un message de la cliente et contient la valeur (aucun fait inventé).
// Aucun fait n'est un droit : il ne sert qu'à CHERCHER dans les sources (Shopify, Futurlog), où il est vérifié (jobs/identite.ts).
// En mémoire seulement : les valeurs (e-mail, téléphone, nom) ne sont jamais journalisées ni écrites en base ; seuls des comptes et des codes de source.
import { EMAIL_RE, SUIVI_RE, TEL_FR_RE, TEL_INTERNATIONAL_RE, normaliserEspaces, stripSignature } from './anonymize.ts';
import { codesPostaux, numerosStricts } from './route/numero.ts';
import type { Formulaire } from '../eval/extract.ts';

export const TYPES_FAIT = ['numero_commande', 'email', 'telephone', 'code_postal', 'numero_suivi', 'nom', 'pays', 'ville', 'point_relais', 'date'] as const;
export type TypeFait = (typeof TYPES_FAIT)[number];
// Types que l'IA peut rendre (le nom et l'indicatif viennent du formulaire ou de l'en-tête).
export const TYPES_FAIT_IA = ['numero_commande', 'email', 'telephone', 'code_postal', 'numero_suivi', 'ville', 'point_relais', 'date'] as const;
export type TypeFaitIA = (typeof TYPES_FAIT_IA)[number];
export type SourceFait = 'formulaire' | 'texte' | 'signature' | 'en_tete' | 'ia';

export interface Fait {
  type: TypeFait;
  valeur: string; // forme normalisée (e-mail en minuscules, téléphone en chiffres, n° « 15400 »)
  source: SourceFait;
  message: number; // rang du message de la cliente dans le fil (0 : le premier)
}

export interface FaitIA { type: TypeFaitIA; valeur: string; extrait: string }

export interface MessageCliente {
  texte: string; // texte lu (citation finale retirée, signature gardée) ; pour un formulaire : le champ Message
  formulaire: Formulaire | null;
  nomEnTete: string | null; // nom du From d'un e-mail libre (déjà filtré par nomPlausible)
}

// N° bouche-trou du champ « Numéro De Commande » (capture de Simon, 2026-11-23 : « 0000 » quand la cliente n'a pas de commande) : chiffres seuls
// (« # » et blancs tolérés), un même chiffre répété (0, 0000, 11111) ou la suite croissante depuis 1 (1234, 12345, 123456). Aucune commande.
// Ne s'applique qu'au champ du formulaire, jamais au texte libre.
export function numeroBoucheTrou(valeur: string | null): boolean {
  const c = (valeur ?? '').replace(/[#\s]/g, '');
  if (!/^\d{1,12}$/.test(c)) return false;
  return /^(\d)\1*$/.test(c) || '123456789'.startsWith(c) && c.length >= 3;
}

const chiffresSeuls = (t: string): string => t.replace(/\D/g, '');

// Téléphone en forme comparable : « +<indicatif><n° sans 0 initial> » quand l'indicatif est connu ou écrit, sinon les chiffres. null : moins de 8 chiffres.
export function normaliserTelephone(brut: string, indicatif: string | null = null): string | null {
  const t = brut.trim();
  const international = /^(?:\+|00)/.test(t);
  let c = chiffresSeuls(t);
  if (international && t.startsWith('00')) c = c.slice(2);
  if (c.length < 8 || c.length > 15) return null;
  if (international) return `+${c}`;
  const ind = indicatif === null ? '' : chiffresSeuls(indicatif);
  if (ind !== '' && ind.length <= 3) return `+${ind}${c.replace(/^0/, '')}`;
  return c;
}

const normaliserEmail = (e: string): string => e.trim().toLowerCase();

function deTexte(texte: string, message: number, sortie: Fait[]): void {
  const corps = stripSignature(texte);
  const source = (v: string): SourceFait => (corps.includes(v) ? 'texte' : 'signature');
  for (const n of numerosStricts(texte)) sortie.push({ type: 'numero_commande', valeur: n, source: corps === texte || numerosStricts(corps).includes(n) ? 'texte' : 'signature', message });
  for (const m of texte.matchAll(EMAIL_RE)) sortie.push({ type: 'email', valeur: normaliserEmail(m[0]), source: source(m[0]), message });
  const tels: string[] = [];
  for (const re of [TEL_INTERNATIONAL_RE, TEL_FR_RE]) {
    for (const m of texte.matchAll(re)) {
      const v = normaliserTelephone(m[0]);
      if (v === null) continue;
      tels.push(chiffresSeuls(m[0]));
      sortie.push({ type: 'telephone', valeur: v, source: source(m[0]), message });
    }
  }
  for (const cp of codesPostaux(texte)) sortie.push({ type: 'code_postal', valeur: cp, source: source(cp), message });
  // N° de suivi : seulement un candidat (8 caractères ou plus, au moins un chiffre, hors téléphone) ; il n'est retenu qu'égal à un colis Futurlog lu.
  for (const m of texte.matchAll(SUIVI_RE)) {
    const v = m[0].toUpperCase();
    if (/^\d+$/.test(v) && tels.some((t) => t.includes(v) || v.includes(t))) continue;
    sortie.push({ type: 'numero_suivi', valeur: v, source: source(m[0]), message });
  }
}

// Extraction déterministe sur les messages de la cliente, dans l'ordre du fil ; un même fait (type, valeur) n'est gardé qu'une fois, à sa première source.
export function extraireFaits(messages: readonly MessageCliente[]): Fait[] {
  const tous: Fait[] = [];
  messages.forEach((m, i) => {
    const f = m.formulaire;
    if (f !== null) {
      if (f.commande !== null && !numeroBoucheTrou(f.commande)) for (const n of numerosStricts(`Commande : ${f.commande}`)) tous.push({ type: 'numero_commande', valeur: n, source: 'formulaire', message: i });
      if (f.email !== null && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) tous.push({ type: 'email', valeur: normaliserEmail(f.email), source: 'formulaire', message: i });
      const tel = f.telephone === null ? null : normaliserTelephone(f.telephone, f.pays);
      if (tel !== null) tous.push({ type: 'telephone', valeur: tel, source: 'formulaire', message: i });
      if (f.nom !== null) tous.push({ type: 'nom', valeur: f.nom.replace(/\s+/g, ' ').trim(), source: 'formulaire', message: i });
      if (f.pays !== null && chiffresSeuls(f.pays) !== '') tous.push({ type: 'pays', valeur: `+${chiffresSeuls(f.pays)}`, source: 'formulaire', message: i });
    } else if (m.nomEnTete !== null) {
      tous.push({ type: 'nom', valeur: m.nomEnTete, source: 'en_tete', message: i });
    }
    deTexte(m.texte, i, tous);
  });
  const vus = new Set<string>();
  return tous.filter((f) => {
    const cle = `${f.type}:${f.valeur}`;
    if (vus.has(cle)) return false;
    vus.add(cle);
    return true;
  });
}

const plat = (t: string): string => normaliserEspaces(t).replace(/\s+/g, ' ').trim().toLowerCase();

// Valeur normalisée d'un fait de l'IA, ou null si elle ne se lit pas dans son propre extrait.
function valeurIA(f: FaitIA): string | null {
  const extrait = plat(f.extrait);
  const valeur = plat(f.valeur);
  if (valeur === '' || extrait === '') return null;
  switch (f.type) {
    case 'numero_commande': {
      const c = chiffresSeuls(valeur);
      // Même forme que les n° lus par le passage (jobs/entree.ts numerosCites) : cinq chiffres.
      return /^\d{5}$/.test(c) && chiffresSeuls(extrait).includes(c) ? c : null;
    }
    case 'telephone': {
      const c = chiffresSeuls(valeur);
      return c.length >= 8 && chiffresSeuls(extrait).includes(c) ? normaliserTelephone(f.valeur) : null;
    }
    case 'email':
      return extrait.includes(valeur) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(valeur) ? valeur : null;
    case 'numero_suivi':
      return extrait.replace(/\s/g, '').includes(valeur.replace(/\s/g, '')) ? valeur.replace(/\s/g, '').toUpperCase() : null;
    default:
      return extrait.includes(valeur) ? valeur : null;
  }
}

export interface ControleIA { retenus: Fait[]; rejetes: number; ecarts: number }

// Contrôle des faits rendus par l'IA : extrait recopié mot pour mot d'un message de la cliente (blancs et casse repliés), valeur lue dans l'extrait.
// `rejetes` : faits inventés ou mal cités ; `ecarts` : faits retenus des types que le code sait lire, absents de la lecture déterministe, plus les
// faits déterministes de ces types (hors signature, hors formulaire : l'IA ne lit que l'unité) que l'IA n'a pas rendus.
export function controlerFaitsIA(faits: readonly FaitIA[] | undefined, textes: readonly string[], deterministes: readonly Fait[]): ControleIA {
  const corpus = textes.map(plat);
  const retenus: Fait[] = [];
  let rejetes = 0;
  for (const f of faits ?? []) {
    const extrait = plat(f.extrait);
    const k = corpus.findIndex((t) => extrait !== '' && t.includes(extrait));
    const v = k < 0 ? null : valeurIA(f);
    if (v === null) {
      rejetes++;
      continue;
    }
    if (!retenus.some((r) => r.type === f.type && r.valeur === v)) retenus.push({ type: f.type, valeur: v, source: 'ia', message: k });
  }
  const LUS: readonly TypeFait[] = ['numero_commande', 'email', 'telephone', 'code_postal'];
  const cle = (f: Fait): string => `${f.type}:${f.valeur}`;
  const ia = new Set(retenus.filter((f) => LUS.includes(f.type)).map(cle));
  const code = new Set(deterministes.filter((f) => LUS.includes(f.type) && f.source === 'texte').map(cle));
  const ecarts = [...ia].filter((c) => !code.has(c)).length + [...code].filter((c) => !ia.has(c)).length;
  return { retenus, rejetes, ecarts };
}

// Valeurs d'un type, toutes sources, sans doublon (ordre du fil).
export const valeursDe = (faits: readonly Fait[], type: TypeFait): string[] => [...new Set(faits.filter((f) => f.type === type).map((f) => f.valeur))];

// Distance d'édition (Levenshtein), bornée : au-delà de `max`, max + 1.
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prec = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cour = [i];
    for (let j = 1; j <= b.length; j++) cour[j] = Math.min(prec[j]! + 1, cour[j - 1]! + 1, prec[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prec = cour;
  }
  return prec[b.length]!;
}

// E-mail « proche » (directive de Simon du 2026-11-23 : « la faute de frappe ou une nouvelle adresse peut arriver ») : deux adresses différentes dont
// l'une est une faute de frappe de l'autre : même domaine et partie locale à deux lettres près au plus, ou même partie locale et domaine voisin (même
// nom, autre extension : « gmail.fr » pour « gmail.com » ; ou deux lettres près : « gmial.com »). Parties locales de moins de quatre lettres : jamais.
export function emailProche(a: string, b: string): boolean {
  const x = a.trim().toLowerCase();
  const y = b.trim().toLowerCase();
  if (x === y) return false;
  const [lx, dx] = [x.slice(0, x.lastIndexOf('@')), x.slice(x.lastIndexOf('@') + 1)];
  const [ly, dy] = [y.slice(0, y.lastIndexOf('@')), y.slice(y.lastIndexOf('@') + 1)];
  if (lx.length < 4 || ly.length < 4 || dx === '' || dy === '') return false;
  if (dx === dy) return distance(lx, ly, 2) <= 2;
  if (lx !== ly) return false;
  const nom = (d: string): string => d.slice(0, d.lastIndexOf('.'));
  return (nom(dx) !== '' && nom(dx) === nom(dy)) || distance(dx, dy, 2) <= 2;
}
