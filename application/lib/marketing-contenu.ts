// Atelier de contenu du module Marketing (lot M2, Simon, 2026-11-24 ; docs/application.md §3 ter) : l'appel à l'agent de contenu et le contexte
// lu dans Shopify. Les règles sont dans core/marketing-contenu.ts, l'état en base dans store/marketing-contenu.ts.
// Ordre d'un geste (écrire, revoir, vérifier), chaque refus AVANT tout appel :
//  1. administration, module ouvert, contenu connu et non archivé, clé de l'API présente ;
//  2. plafond mensuel des dépenses IA (store/appels-ia.ts lireCouts) : atteint ou illisible, aucun appel ; aucun plafond posé : appel permis ;
//  3. fiches produit choisies (au plus 5, read_products, champs SEO compris) : Shopify indisponible, aucun appel (jamais un texte sans ses fiches) ;
//     pour un e-mail, la liste M1 en clair (nom, critère, nombre d'abonnées, jamais une cliente) ; nombre illisible : « nombre inconnu » ;
//  4. plafond du jour réservé avant l'appel (store/marketing-contenu.ts reserverAppel) ;
//  5. un appel, sortie structurée relue par le code (lireSortie), coût écrit (usage `marketing_contenu`), verdicts recalculés et enregistrés.
// Aucune écriture dans Shopify : le contenu se copie ou s'exporte (MARKETING-M2-PUBLICATION). Le blog n'est pas lu (read_content non accordé,
// MARKETING-M2-LECTURE-BLOG) : le texte existant se colle.
import { lireCouts, enregistrerAppel } from '../../store/appels-ia.ts';
import { lireReglagesAgent } from '../../store/agent.ts';
import type { Db } from '../../store/db.ts';
import type { Role } from '../../store/reglages.ts';
import { lireReglagesMarketing } from '../../store/marketing.ts';
import {
  completerAppel, enregistrerTexte, lireChecklist, lireContenu, marquerPret, preparerTexte, reserverAppel,
} from '../../store/marketing-contenu.ts';
import type { ContenuLu, RefusContenu } from '../../store/marketing-contenu.ts';
import { decoderReponse, empreinteTexte, lireSortie, parametresContenu } from '../../core/marketing-contenu.ts';
import type { Brief, FicheContexte, GesteContenu, ResultatChecklist, Sources, TexteContenu } from '../../core/marketing-contenu.ts';
import { lireFichesParIds } from '../../connectors/shopify-fiches.ts';
import type { FicheProduit } from '../../connectors/shopify-fiches.ts';
import { listeDeCode } from '../../connectors/shopify-marketing.ts';
import { compterSegment } from '../../connectors/shopify.ts';
import type { ClientAgent } from './agent-sav.ts';
import { lireAvecShopify } from './lecture-directe.ts';
import type { Lecture } from './lecture-directe.ts';

type Env = Record<string, string | undefined>;
// Durée d'un appel : un long article tient sous 90 s ; la route ou l'action pose maxDuration au-dessus.
export const DELAI_APPEL_CONTENU_MS = 90_000;

export const ficheContexte = (f: FicheProduit): FicheContexte => ({
  produitId: f.produitId, titre: f.titre, url: f.urlEnLigne, description: f.description, type: f.type, titreSeo: f.seo?.titre ?? null, descriptionSeo: f.seo?.description ?? null,
});

export interface ContexteShopify {
  fiches: (ids: readonly number[]) => Promise<Lecture<FicheContexte[]>>;
  // Nombre d'abonnées de la liste M1 (critère seul, jamais une cliente) ; null si illisible.
  tailleListe: (code: string) => Promise<number | null>;
}

export function contexteShopify(env: Env = process.env): ContexteShopify {
  return {
    fiches: async (ids) => (ids.length === 0 ? { etat: 'ok', valeur: [] } : lireAvecShopify(env, async (c, j) => (await lireFichesParIds(c, j, ids)).map(ficheContexte))),
    tailleListe: async (code) => {
      const l = listeDeCode(code);
      if (l === null) return null;
      const r = await lireAvecShopify(env, (c, j) => compterSegment(c, j, l.segment, { ...l.filtres, abonneesEmail: true }));
      return r.etat === 'ok' ? r.valeur : null;
    },
  };
}

export interface DependancesContenu {
  db: Db;
  client: () => ClientAgent | null;
  shopify: ContexteShopify;
  maintenant?: () => Date;
}

export type RefusProduction = RefusContenu | 'cle_absente' | 'plafond_mois' | 'plafond_illisible' | 'shopify_indisponible' | 'texte_vide'
  | 'agent_indisponible' | 'agent_refus' | 'agent_tronque' | 'sortie_illisible';
export type IssueProduction = { ok: true; resultat: ResultatChecklist; changements: string[] } | { ok: false; refus: RefusProduction; codes?: string[] };

// Sources du code (brief, fiches) d'un contenu : relues dans Shopify à chaque jugement, jamais gardées en base.
export async function sourcesDe(shopify: ContexteShopify, brief: Brief): Promise<Lecture<Sources>> {
  const f = await shopify.fiches(brief.produits);
  return f.etat === 'ok' ? { etat: 'ok', valeur: { brief, fiches: f.valeur } } : f;
}

export async function produire(d: DependancesContenu, p: { role: Role; auteur: string; id: number; geste: GesteContenu; texte?: TexteContenu | null }): Promise<IssueProduction> {
  const maintenant = (d.maintenant ?? (() => new Date()))();
  if (p.role !== 'admin') return { ok: false, refus: 'reserve_admin' };
  if (!(await lireReglagesMarketing(d.db)).actif) return { ok: false, refus: 'module_coupe' };
  const c: ContenuLu | null = await lireContenu(d.db, p.id);
  if (c === null) return { ok: false, refus: 'contenu_inconnu' };
  if (c.statut === 'archive') return { ok: false, refus: 'archive' };
  // Texte à revoir ou à vérifier : celui collé (ou saisi) s'il est donné, sinon celui en base ; écrire part du brief seul.
  const texte = p.geste === 'ecrire' ? null : preparerTexte(p.texte ?? c.texte, c.type);
  if (p.geste !== 'ecrire' && (texte === null || texte.corps === '')) return { ok: false, refus: 'texte_vide' };
  const client = d.client();
  if (client === null) return { ok: false, refus: 'cle_absente' };
  try {
    if ((await lireCouts(d.db, maintenant)).etat === 'atteint') return { ok: false, refus: 'plafond_mois' };
  } catch {
    return { ok: false, refus: 'plafond_illisible' };
  }
  const sources = await sourcesDe(d.shopify, c.brief);
  if (sources.etat !== 'ok') return { ok: false, refus: 'shopify_indisponible' };
  const listeCode = c.type === 'email' ? c.brief.liste : null;
  const listeM1 = listeCode === null ? null : listeDeCode(listeCode);
  const liste = listeM1 === null ? null : { nom: listeM1.nom, critere: listeM1.critere, taille: await d.shopify.tailleListe(listeM1.code) };
  const checklist = await lireChecklist(d.db);
  const modele = (await lireReglagesAgent(d.db)).modele;

  const reserve = await reserverAppel(d.db, { maintenant, contenuId: c.id, geste: p.geste, modele, auteur: p.auteur });
  if (!reserve.ok) return reserve;
  const params = parametresContenu({ geste: p.geste, type: c.type, exigences: checklist.exigences, brief: c.brief, fiches: sources.valeur.fiches, liste, texte }, modele);
  let rep: unknown;
  try {
    rep = await client.messages.create(params, { timeout: DELAI_APPEL_CONTENU_MS });
  } catch {
    await completerAppel(d.db, reserve.id, 'api');
    return { ok: false, refus: 'agent_indisponible' };
  }
  const lu = decoderReponse(rep);
  await enregistrerAppel(d.db, { usage: 'marketing_contenu', modele, jetons: lu.usage, le: maintenant });
  if (!lu.ok) {
    await completerAppel(d.db, reserve.id, lu.issue);
    return { ok: false, refus: lu.issue === 'refus' ? 'agent_refus' : lu.issue === 'tronque' ? 'agent_tronque' : 'sortie_illisible' };
  }
  const sortie = lireSortie(p.geste, c.type, lu.json);
  if (!sortie.ok) {
    await completerAppel(d.db, reserve.id, sortie.refus);
    return { ok: false, refus: 'sortie_illisible' };
  }
  // Vérifier : le texte jugé est celui envoyé ; écrire et revoir : celui rendu par l'agent. Les verdicts de l'agent ne valent que pour CE texte.
  const final = sortie.sortie.texte ?? texte!;
  const e = await enregistrerTexte(d.db, {
    role: p.role, auteur: p.auteur, id: c.id, texte: final, sources: sources.valeur,
    agent: { empreinte: empreinteTexte(final), verdicts: sortie.sortie.verdicts },
    changements: p.geste === 'revoir' ? sortie.sortie.changements : p.geste === 'ecrire' ? null : undefined,
  });
  await completerAppel(d.db, reserve.id, e.ok ? 'ok' : 'trop_long');
  if (!e.ok) return e;
  return { ok: true, resultat: e.resultat, changements: sortie.sortie.changements };
}

// Enregistrer un texte saisi (sans appel) : verdicts du code recalculés ; Shopify indisponible : jugé sans les fiches (chiffres des fiches refusés,
// liens des produits non exigés) ; « prêt » relit toujours les fiches et refuse sans elles.
export async function enregistrerSaisie(d: Pick<DependancesContenu, 'db' | 'shopify'>, p: { role: Role; auteur: string; id: number; texte: TexteContenu; brief?: Brief }) {
  const c = await lireContenu(d.db, p.id);
  if (c === null) return { ok: false, refus: 'contenu_inconnu' } as const;
  const brief = p.brief ?? c.brief;
  const s = await sourcesDe(d.shopify, brief);
  return enregistrerTexte(d.db, { ...p, brief, sources: s.etat === 'ok' ? s.valeur : { brief, fiches: [] } });
}

// « Prêt » : fiches relues (Shopify indisponible : refus, pour ne pas juger sur un contexte manquant), puis store/marketing-contenu.ts marquerPret.
export async function rendrePret(d: Pick<DependancesContenu, 'db' | 'shopify'>, p: { role: Role; auteur: string; id: number }) {
  const c = await lireContenu(d.db, p.id);
  if (c === null) return { ok: false, refus: 'contenu_inconnu' } as const;
  const s = await sourcesDe(d.shopify, c.brief);
  if (s.etat !== 'ok') return { ok: false, refus: 'shopify_indisponible' } as const;
  return marquerPret(d.db, { ...p, sources: s.valeur });
}

export const REFUS_CONTENU_EN_CLAIR: Readonly<Record<string, string>> = {
  reserve_admin: 'Réservé à l’administration.',
  module_coupe: 'Le module Marketing est coupé.',
  contenu_inconnu: 'Ce contenu n’existe pas.',
  archive: 'Ce contenu est archivé.',
  type_inconnu: 'Type de contenu inconnu.',
  titre_invalide: 'Le titre est vide ou trop long (200 caractères au plus).',
  texte_invalide: 'Le texte est vide ou trop long.',
  texte_vide: 'Collez d’abord le texte à revoir ou à vérifier.',
  cle_absente: 'La clé de l’agent n’est pas configurée : aucun appel n’est possible.',
  plafond_mois: 'Le plafond mensuel des dépenses IA est atteint : l’agent n’est pas appelé. La vérification par le code reste possible.',
  plafond_illisible: 'Les dépenses du mois sont illisibles : l’agent n’est pas appelé.',
  plafond_jour: 'Le nombre d’appels du jour à l’atelier est atteint : reprise demain. La vérification par le code reste possible.',
  shopify_indisponible: 'Les fiches produit n’ont pas pu être lues dans Shopify : réessayez dans un instant.',
  agent_indisponible: 'L’agent n’a pas répondu : rien n’a été changé.',
  agent_refus: 'L’agent a refusé de traiter ce contenu : rien n’a été changé.',
  agent_tronque: 'La réponse de l’agent était trop longue : rien n’a été changé. Raccourcissez le texte ou le brief.',
  sortie_illisible: 'La réponse de l’agent était illisible : rien n’a été changé.',
  bloquantes: 'Des exigences bloquantes ne sont pas respectées : le contenu reste en brouillon.',
  version_changee: 'La checklist a changé entre-temps : rechargez la page.',
  modele_invalide: 'Le modèle de l’agent est invalide.',
  sujet_vide: 'Le sujet du brief est requis.',
  brief_long: 'Le brief est trop long (sujet et objectif : 300 caractères, public : 200).',
  mots_cles: 'Huit mots-clés au plus, de 60 caractères chacun.',
  produits: 'Cinq produits au plus.',
  liste: 'Liste de campagne inconnue.',
  vide: 'La checklist doit garder au moins une exigence.',
  trop_d_exigences: 'Quarante exigences au plus.',
  code_invalide: 'Code d’exigence invalide (lettres minuscules, chiffres et _).',
  code_double: 'Deux exigences ont le même code.',
  code_inconnu: 'Une exigence « par le code » doit être un contrôle connu, et un contrôle connu ne peut pas passer « par l’agent ».',
  libelle: 'Libellé vide, trop long ou avec des caractères interdits.',
  types: 'Chaque exigence vaut pour au moins un type de contenu.',
  interdit_retire: 'Les interdits (santé, chiffres, prix, code promo, livraison, données de cliente) restent actifs et bloquants.',
};
