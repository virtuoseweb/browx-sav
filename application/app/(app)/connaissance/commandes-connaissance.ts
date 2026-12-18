'use server';
// Server Actions de « Base de connaissance » (H12 c et d, lot K5). Session relue côté serveur, ouvertes à toute personne autorisée (équipe ou
// administration) ; hors liste : renvoi vers /connexion avant toute lecture de la base. Chaque écriture refait côté serveur les contrôles du magasin
// (store/connaissance.ts : controlerInformation, auteur, état attendu) et le contrôle d'empreinte : l'empreinte postée est celle vue à l'ouverture de la
// page ; changée entre-temps, rien n'est écrit (« Quelqu'un vient de modifier cette information »). Aucun autre champ caché n'est cru : le produit est
// relu dans la liste des produits connus, la question d'une cliente est relue en base. Retour par `?info=<code>` (liste fermée, lib/connaissance.ts).
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../auth.ts';
import { base } from '../../../lib/base.ts';
import { produitsChoisis, saisieDeFormulaire } from '../../../lib/connaissance.ts';
import type { CodeRetour } from '../../../lib/connaissance.ts';
import { roleDe } from '../../../../store/reglages.ts';
import {
  RefusConnaissance, creerInformation, ecarterInformation, etiquetterInformation, lireInformation, lireQuestion, modifierInformation, retablirInformation, revenirAVersion,
  titresProduits, verifierInformation,
} from '../../../../store/connaissance.ts';
import type { Source } from '../../../../core/connaissance-controle.ts';

async function membre(): Promise<string> {
  const session = await auth();
  const adresse = (session?.user?.email ?? '').trim().toLowerCase();
  if (roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN) === null) redirect('/connexion');
  return adresse;
}

const champ = (f: FormData, nom: string): string => {
  const v = f.get(nom);
  return typeof v === 'string' ? v : '';
};
const entier = (f: FormData, nom: string): number | null => {
  const v = champ(f, nom);
  return /^\d{1,9}$/.test(v) ? Number(v) : null;
};
const empreinteVue = (f: FormData): string | null => {
  const v = champ(f, 'empreinte');
  return /^[0-9a-f]{64}$/.test(v) ? v : null;
};
// Version vue à l'ouverture (revue adverse du lot K) : exigée ; chaque geste l'incrémente, un écart fait entre-temps refuse donc aussi la modification.
const versionVue = (f: FormData): number | null => entier(f, 'version_vue');

function codeDe(e: unknown): CodeRetour {
  if (!(e instanceof RefusConnaissance)) return 'echec';
  if (e.code === 'controle' || e.code === 'auteur_invalide') return 'controle';
  if (e.code === 'version_changee') return 'version_changee';
  if (e.code === 'introuvable') return 'introuvable';
  if (e.code === 'etat_invalide' || e.code === 'version_inconnue') return 'etat_invalide';
  return 'echec';
}

// Le geste, puis la redirection hors de tout try (redirect lève NEXT_REDIRECT).
async function finir(cible: string, code: CodeRetour): Promise<never> {
  revalidatePath('/', 'layout');
  redirect(`${cible}${cible.includes('?') ? '&' : '?'}info=${code}`);
}

export async function ajouterInformation(f: FormData): Promise<void> {
  const auteur = await membre();
  const questionId = entier(f, 'question_id');
  const retourErreur = questionId === null ? '/connaissance/nouvelle' : `/connaissance/nouvelle?question=${questionId}`;
  const { db } = base();
  const catalogue = await titresProduits(db);
  const s = saisieDeFormulaire(f, catalogue, new Date());
  if (!s.ok) return finir(retourErreur, s.code);
  // Plusieurs produits cochés (components/choix-produits.tsx) : une information par produit, chacun relu dans le catalogue ; aucun : sans produit.
  const choisis = produitsChoisis(f, catalogue);
  const sujetSaisi = typeof f.get('sujet') === 'string' ? String(f.get('sujet')).trim() : '';
  if (questionId !== null) {
    const q = await lireQuestion(db, questionId);
    if (q === null || !['a_chercher', 'en_cours', 'sans_resultat'].includes(q.etat)) return finir('/connaissance', 'question_introuvable');
  }
  let id: number | null = null;
  let code: CodeRetour = 'creee';
  try {
    // Écrite par une personne de l'équipe : elle en répond, l'information naît vérifiée (décision 12 de docs/decisions-delegation.md).
    for (const [i, p] of (choisis.length === 0 ? [null] : choisis).entries()) {
      const e = await creerInformation(db, {
        origine: 'equipe', sujet: sujetSaisi === '' && p !== null ? [...p.titre].slice(0, 120).join('') : s.valeurs.sujet, produitId: p?.id ?? null, produitTitre: p?.titre ?? null,
        question: s.valeurs.question, reponse: s.valeurs.reponse, sources: s.valeurs.sources, auteur, etat: 'verifiee',
        questionId: i === 0 ? questionId : null, // la question en attente est close une fois, par la première information
      });
      id ??= e.id;
    }
  } catch (e) {
    code = codeDe(e);
  }
  return finir(id === null ? retourErreur : `/connaissance/${id}`, code);
}

export async function enregistrerInformation(f: FormData): Promise<void> {
  const auteur = await membre();
  const id = entier(f, 'id');
  if (id === null) return finir('/connaissance', 'introuvable');
  const vue = empreinteVue(f);
  const vv = versionVue(f);
  if (vue === null || vv === null) return finir(`/connaissance/${id}`, 'version_changee');
  const { db } = base();
  const actuelle = await lireInformation(db, id);
  if (actuelle === null) return finir('/connaissance', 'introuvable');
  const s = saisieDeFormulaire(f, await titresProduits(db), new Date(), actuelle.sources as Source[]);
  if (!s.ok) return finir(`/connaissance/${id}`, s.code);
  let code: CodeRetour = 'modifiee';
  try {
    await modifierInformation(db, {
      id, empreinteVue: vue, versionVue: vv, sujet: s.valeurs.sujet, question: s.valeurs.question, reponse: s.valeurs.reponse, sources: s.valeurs.sources, auteur,
      // Une fiche Shopify garde son produit : il ne se choisit que pour une information de l'équipe ou d'une recherche.
      ...(actuelle.origine === 'fiche_shopify' ? {} : { produitId: s.valeurs.produit?.id ?? null, produitTitre: s.valeurs.produit?.titre ?? null }),
    });
  } catch (e) {
    code = codeDe(e);
  }
  return finir(`/connaissance/${id}`, code);
}

async function changer(f: FormData, faire: typeof verifierInformation, ok: CodeRetour, confirmation = false): Promise<never> {
  const auteur = await membre();
  const id = entier(f, 'id');
  if (id === null) return finir('/connaissance', 'introuvable');
  if (confirmation && champ(f, 'confirme') !== 'oui') return finir(`/connaissance/${id}`, 'confirmation');
  const vue = empreinteVue(f);
  const vv = versionVue(f);
  if (vue === null || vv === null) return finir(`/connaissance/${id}`, 'version_changee');
  let code: CodeRetour = ok;
  try {
    await faire(base().db, { id, empreinteVue: vue, versionVue: vv, auteur });
  } catch (e) {
    code = codeDe(e);
  }
  return finir(`/connaissance/${id}`, code);
}

export async function verifierUneInformation(f: FormData): Promise<void> { await changer(f, verifierInformation, 'verifiee'); }
export async function ecarterUneInformation(f: FormData): Promise<void> { await changer(f, ecarterInformation, 'ecartee', true); }
export async function retablirUneInformation(f: FormData): Promise<void> { await changer(f, retablirInformation, 'retablie'); }

// Qui répond avec cette information (ETIQ-FICHE-1218) : `service` ou `equipe`, rien d'autre n'est cru ; même contrôle de version que les autres gestes.
export async function etiquetterUneInformation(f: FormData): Promise<void> {
  const auteur = await membre();
  const id = entier(f, 'id');
  if (id === null) return finir('/connaissance', 'introuvable');
  const etiquette = champ(f, 'etiquette');
  if (etiquette !== 'service' && etiquette !== 'equipe') return finir(`/connaissance/${id}`, 'etat_invalide');
  const vue = empreinteVue(f);
  const vv = versionVue(f);
  if (vue === null || vv === null) return finir(`/connaissance/${id}`, 'version_changee');
  let code: CodeRetour = etiquette === 'service' ? 'etiquette_service' : 'etiquette_equipe';
  try {
    await etiquetterInformation(base().db, { id, empreinteVue: vue, versionVue: vv, auteur, etiquette });
  } catch (e) {
    code = codeDe(e);
  }
  return finir(`/connaissance/${id}`, code);
}

export async function revenirAUneVersion(f: FormData): Promise<void> {
  const auteur = await membre();
  const id = entier(f, 'id');
  const version = entier(f, 'version');
  if (id === null || version === null) return finir('/connaissance', 'introuvable');
  const vue = empreinteVue(f);
  const vv = versionVue(f);
  if (vue === null || vv === null) return finir(`/connaissance/${id}`, 'version_changee');
  let code: CodeRetour = 'version';
  try {
    await revenirAVersion(base().db, { id, version, empreinteVue: vue, versionVue: vv, auteur });
  } catch (e) {
    code = codeDe(e);
  }
  return finir(`/connaissance/${id}`, code);
}

// Validation par lots (Simon, 2026-12-15) : chaque case porte « id.version.empreinte » de l'information vue ; chacune passe par le même geste que
// « Vérifier » sur sa fiche (version vue relue, refus si elle a changé). Au plus 100 ; une seule refusée suffit à le dire.
export async function verifierLaSelection(f: FormData): Promise<void> {
  const auteur = await membre();
  const choix = f.getAll('choix').filter((v): v is string => typeof v === 'string').slice(0, 100)
    .map((v) => /^(\d{1,9})\.(\d{1,9})\.([0-9a-f]{64})$/.exec(v)).filter((m): m is RegExpExecArray => m !== null);
  if (choix.length === 0) return finir('/connaissance', 'introuvable');
  let code: CodeRetour = 'verifiee';
  for (const m of choix) {
    try {
      await verifierInformation(base().db, { id: Number(m[1]), versionVue: Number(m[2]), empreinteVue: m[3]!, auteur });
    } catch (e) {
      code = codeDe(e);
    }
  }
  return finir('/connaissance', code);
}
