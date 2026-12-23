// Réponses types dans « Répondre » (lot « Répondre ») : logique pure, sans base ni réseau, testée par reponses-equipe.spec.ts.
//  - remplir : les variables d'un texte (« {prenom} », « {numero_commande} »…) prennent leur valeur lue sur la demande ; une variable sans valeur
//    RESTE visible (jamais une valeur inventée) et l'envoi la refuse (lib/envoi-manuel.ts, validerTexte : `variable_restante`) ;
//  - anonymiser : avant d'enregistrer une réponse, les valeurs propres à la demande redeviennent des variables ;
//  - controler : une donnée personnelle encore lisible (e-mail, téléphone, n° de commande hors variable) ou un mot refusé (mots de l'équipe,
//    promesse de date, remboursement, geste commercial) interdit l'enregistrement.
// Ces textes sont d'usage MANUEL, et exemples de ton de la réponse préparée seulement (REPONSES-EXEMPLE-IA-1219) : ni le routeur ni un envoi automatique ne les lisent (store/reponses-equipe.ts).
import { LIEN_PORTAIL, donneesPersonnelles } from '../../core/modeles.ts';
import { stripQuoted } from '../../core/anonymize.ts';
import { filtrerGabarit } from '../../core/proposition.ts';
import type { RegleFiltre } from '../../core/proposition.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';

import { VARIABLE, VARIABLES_REPONSE, presente, remplir, variablesRestantes } from './variables-reponse.ts';
import type { VariableReponse, Valeurs } from './variables-reponse.ts';
import type { SuiviReponse } from './suivi-reponse.ts';
export { VARIABLES_REPONSE, remplir, variablesRestantes };
export type { VariableReponse, Valeurs };

// « Camille Martin-Durand » : prénom = premier mot, nom = le reste. Une adresse e-mail n'est jamais un nom.
export function decouperNom(complet: string | null | undefined): { prenom: string | null; nom: string | null } {
  const mots = (complet ?? '').normalize('NFC').trim().split(/\s+/).filter((m) => m !== '');
  if (mots.length === 0 || mots.some((m) => m.includes('@'))) return { prenom: null, nom: null };
  return { prenom: mots[0]!, nom: mots.length > 1 ? mots.slice(1).join(' ') : null };
}

const echapper = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const FRONTIERE_G = '(?<![\\p{L}\\p{N}])';
const FRONTIERE_D = '(?![\\p{L}\\p{N}])';

// Formes sous lesquelles une valeur peut être écrite dans le texte : la valeur, et pour un n° de commande ou un téléphone, ses variantes courantes.
function formes(nom: VariableReponse, valeur: string): RegExp[] {
  const v = valeur.trim();
  const motif = (s: string, bornes = true): RegExp => new RegExp(`${bornes ? FRONTIERE_G : ''}${s}${bornes ? FRONTIERE_D : ''}`, 'giu');
  if (nom === 'numero_commande') {
    const chiffres = v.replace(/^#/, '');
    return [motif(`#?\\s?${echapper(chiffres)}`)];
  }
  if (nom === 'telephone') {
    const c = v.replace(/\D/g, '');
    if (c.length < 6) return [];
    // Les mêmes chiffres, séparés ou non par des espaces, points ou tirets ; un numéro français (0 puis 9 chiffres) aussi en +33 ou 0033, avec ou sans « (0) ».
    const sep = (chiffres: string): string => [...chiffres].map((x) => echapper(x)).join('[\\s.-]?');
    const formesTel = [`\\+?${sep(c)}`];
    if (/^0\d{9}$/.test(c)) formesTel.push(`(?:\\+|00)33[\\s.-]?(?:\\(0\\)[\\s.-]?)?${sep(c.slice(1))}`);
    return [new RegExp(`(?<![\\d+])(?:${formesTel.join('|')})(?!\\d)`, 'gu')];
  }
  if (nom === 'adresse') return [motif(echapper(v).replace(/\s+/g, '\\s+'), false)];
  if (nom === 'email' || nom === 'lien_suivi') return [motif(echapper(v), false)];
  return [motif(echapper(v).replace(/\s+/g, '\\s+'))];
}

// Ordre : les valeurs longues d'abord (un e-mail avant le prénom qu'il contient, le nom complet avant le prénom).
const ORDRE: readonly VariableReponse[] = ['lien_suivi', 'email', 'adresse', 'telephone', 'numero_suivi', 'numero_commande', 'transporteur', 'nom', 'prenom'];

export function anonymiser(texte: string, valeurs: Valeurs): string {
  let t = texte.normalize('NFC');
  for (const nom of ORDRE) {
    const v = valeurs[nom];
    if (!presente(v) || (nom !== 'numero_commande' && [...v.trim()].length < 2)) continue;
    for (const m of formes(nom, v)) t = t.replace(m, `{${nom}}`);
  }
  return t;
}

// Texte d'une réponse déjà envoyée, proposé à l'enregistrement : tout ce qui suit le début de l'historique cité (« a écrit : », « wrote: », Outlook,
// séparateur) est écarté, ainsi que les lignes « > » (même règle que le routeur, core/anonymize.ts). Rien n'est ajouté ni deviné : `controler` reste le filet.
export const texteAEnregistrer = (texteBrut: string): string => stripQuoted(texteBrut);

export type RefusReponse = 'vide' | 'trop_long' | 'email' | 'telephone' | 'numero_commande' | 'prenom' | 'mots' | 'promesse' | 'accolades' | 'lien';

// Règles du filtre de la proposition (core/proposition.ts) qui visent une promesse : date ou délai, remboursement, avoir, offert, geste, commercial.
const REGLES_PROMESSE: readonly RegleFiltre[] = ['date_delai', 'remboursement', 'avoir', 'offert', 'geste', 'commercial'];
export const TEXTE_REPONSE_MAX = 5000;

// Téléphone écrit en groupes inégaux (« 0612 345 678 », « +32 470 123 456 ») que la regex de core/modeles.ts, faite pour les paires de chiffres,
// ne lit pas : une suite de 9 à 15 chiffres, séparés ou non par un espace, un point ou un tiret, qui ne prolonge aucun autre nombre.
const TELEPHONE_LIBRE = /(?<![\d+])(?:\+|00)?\d(?:[\s.-]?\d){8,14}(?!\d)/;

// Un lien écrit : adresse avec http(s) ou www, ou nom de site suivi d'une extension courante. Le lien du portail (core/modeles.ts) est le seul admis ;
// un lien de suivi porte souvent le code postal de la cliente. Les adresses e-mail sont retirées avant (déjà refusées comme e-mail).
const EXTENSIONS_LIEN = 'com|fr|net|org|io|eu|be|ch|co|app|me|shop|info|biz|test|dev|tech|uk|de|es|it|nl|lu|ca|us';
const LIEN_ECRIT = new RegExp(`https?://|\\bwww\\.|(?<![\\p{L}\\p{N}@.-])[\\p{L}\\p{N}-]+(?:\\.[\\p{L}\\p{N}-]+)*\\.(?:${EXTENSIONS_LIEN})(?![\\p{L}\\p{N}-])`, 'iu');
const PORTAIL_SEUL = new RegExp(`${echapper(LIEN_PORTAIL)}(?![\\p{L}\\p{N}/?#=&%_-]|\\.[\\p{L}\\p{N}])`, 'giu');
const lienEcrit = (t: string): boolean => LIEN_ECRIT.test(t.replace(PORTAIL_SEUL, ' ').replace(/\S+@\S+/g, ' '));

const sansVariables = (t: string): string => t.replace(VARIABLE, ' ');

// Refus d'un texte déjà anonymisé, avant tout enregistrement. Liste vide : enregistrable. Les variables connues sont retirées avant les contrôles
// (« {numero_commande} » n'est pas un code interne). Toute autre accolade est refusée : un texte à variables n'a que celles de la liste.
export function controler(texteAnonymise: string): RefusReponse[] {
  const refus = new Set<RefusReponse>();
  const t = texteAnonymise.replace(/\r\n?/g, '\n').trim();
  if (t === '') refus.add('vide');
  if ([...t].length > TEXTE_REPONSE_MAX) refus.add('trop_long');
  if (variablesRestantes(t).some((n) => !(VARIABLES_REPONSE as readonly string[]).includes(n) && n !== 'lien_portail')) refus.add('accolades');
  if (/[{}]/.test(t.replace(VARIABLE, ''))) refus.add('accolades');
  // Un prénom écrit après « Bonjour » alors que la page ne le connaissait pas (rien à remplacer) : un nom propre ne se détecte pas autrement.
  if (/^\s*(?:[Bb]onjour|[Bb]onsoir|[Ss]alut|[Cc]h[eè]re?)[ \t]+(?!Madame\b|Monsieur\b|Mesdames\b|Messieurs\b|\{)\p{Lu}[\p{L}'’-]+/u.test(t)) refus.add('prenom');
  const nu = sansVariables(t);
  const perso = donneesPersonnelles(nu);
  if (perso.includes('adresse_email')) refus.add('email');
  if (perso.includes('telephone') || TELEPHONE_LIBRE.test(nu)) refus.add('telephone');
  if (perso.includes('numero_commande')) refus.add('numero_commande');
  if (lienEcrit(nu)) refus.add('lien');
  if (trouverMotsInterdits(nu).length > 0) refus.add('mots');
  // Chiffres d'un téléphone ou d'un n° de commande restés lisibles : déjà refusés ci-dessus, le filtre les lirait comme une date.
  if (perso.length === 0 && !refus.has('telephone') && filtrerGabarit(nu).some((r) => REGLES_PROMESSE.includes(r))) refus.add('promesse');
  return [...refus];
}

export type IssueEnregistrement = { ok: true; texte: string } | { ok: false; refus: RefusReponse[]; texte: string };

// Anonymise puis contrôle : l'aperçu montre `texte` dans les deux cas.
export function preparerEnregistrement(brut: string, valeurs: Valeurs): IssueEnregistrement {
  const texte = anonymiser(brut.replace(/\r\n?/g, '\n'), valeurs).trim();
  const refus = controler(texte);
  return refus.length === 0 ? { ok: true, texte } : { ok: false, refus, texte };
}

// Valeurs lues sur la page de la demande, sans appel de plus. Ce qui n'est pas sûr reste vide, donc visible et bloquant : plusieurs commandes
// citées (laquelle ?), plusieurs n° de suivi, téléphone et adresse. Le lien de suivi porte souvent le code postal : lu en direct, jamais gardé.
export function valeursDeLaDemande(e: {
  nomShopify: string | null; nomGmail: string | null; emailGmail: string | null; commandes: readonly string[]; suivis: readonly (string | null)[];
  suivi?: SuiviReponse; // lu dans Shopify au moment d'afficher la page (lib/suivi-reponse.ts) ; absent (campagne) : le n° de Futurlog seul, aucun lien
}): Valeurs {
  const { prenom, nom } = decouperNom(presente(e.nomShopify) ? e.nomShopify : e.nomGmail);
  const suivis = [...new Set(e.suivis.filter(presente))];
  return {
    prenom, nom, email: presente(e.emailGmail) ? e.emailGmail.trim() : null,
    numero_commande: e.commandes.length === 1 ? e.commandes[0]! : null,
    numero_suivi: e.suivi !== undefined ? e.suivi.numero : suivis.length === 1 ? suivis[0]! : null,
    lien_suivi: e.suivi?.lien ?? null, transporteur: e.suivi?.transporteur ?? null,
    telephone: null, adresse: null, lien_portail: LIEN_PORTAIL,
  };
}
