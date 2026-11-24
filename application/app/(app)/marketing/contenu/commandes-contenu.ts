'use server';
// Server Actions de l'atelier de contenu (lot M2, docs/application.md §3 ter), réservées à l'administration : chacune relit la session et le module
// (coupé : introuvable, comme les pages). Aucune écriture dans Shopify : Shopify n'est que lu (fiches choisies, nombre d'abonnées d'une liste).
// - creer : type, titre et brief validés (core/marketing-contenu.ts validerBrief), puis la page du contenu.
// - agir : un seul formulaire (brief et texte) et un bouton par geste : « Enregistrer » sans appel ; « Écrire », « Revoir », « Vérifier » appellent
//   l'agent (lib/marketing-contenu.ts produire : plafonds, fiches, sortie relue, verdicts recalculés par le code).
// - pret, archiver : statut ; « prêt » rejoue la checklist courante et refuse si une exigence bloquante n'est pas respectée.
// - enregistrerChecklist : nouvelle version de la checklist (versionAttendue relue), journalisée.
import Anthropic from '@anthropic-ai/sdk';
import { notFound, redirect } from 'next/navigation';
import { auth, autorisee } from '../../../../auth.ts';
import { base } from '../../../../lib/base.ts';
import { reglagesMarketing } from '../../../../lib/marketing.ts';
import { contexteShopify, enregistrerSaisie, produire, rendrePret } from '../../../../lib/marketing-contenu.ts';
import type { ClientAgent } from '../../../../lib/agent-sav.ts';
import { archiverContenu, creerContenu, enregistrerChecklist, lireContenu } from '../../../../../store/marketing-contenu.ts';
import { roleDe } from '../../../../../store/reglages.ts';
import type { Role } from '../../../../../store/reglages.ts';
import { CODES_LISTES } from '../../../../../connectors/shopify-marketing.ts';
import { EXIGENCES_MAX, GESTES_CONTENU, MODES_EXIGENCE, TYPES_CONTENU, validerBrief } from '../../../../../core/marketing-contenu.ts';
import type { Exigence, GesteContenu, ModeExigence, TypeContenu } from '../../../../../core/marketing-contenu.ts';

const champ = (f: FormData, nom: string): string => {
  const v = f.get(nom);
  return typeof v === 'string' ? v : '';
};
const ID = /^[1-9]\d{0,9}$/;

// Clé de l'agent : ANTHROPIC_API_KEY du service, comme « Demander à l'agent » ; absente ou au modèle : aucun appel. Un seul essai par geste.
function clientAnthropic(): ClientAgent | null {
  const cle = process.env.ANTHROPIC_API_KEY?.trim() ?? '';
  if (cle === '' || cle.startsWith('REMPLACER_')) return null;
  return new Anthropic({ apiKey: cle, maxRetries: 0 }) as unknown as ClientAgent;
}

// Session, administration, module ouvert (coupé : introuvable). Rend le membre ou le code du refus.
async function garde(): Promise<{ adresse: string; role: Role } | 'reserve_admin'> {
  const session = await auth();
  const adresse = session?.user?.email ?? '';
  const role = roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN);
  if (role === null) redirect('/connexion');
  const r = await reglagesMarketing();
  if (r === null || !r.actif) notFound();
  if (role !== 'admin') return 'reserve_admin';
  return { adresse, role };
}

const briefDe = (f: FormData) => validerBrief({
  sujet: champ(f, 'sujet'), public: champ(f, 'public'), objectif: champ(f, 'objectif'), motsCles: champ(f, 'mots_cles'),
  produits: f.getAll('produits').filter((p): p is string => typeof p === 'string'), liste: champ(f, 'liste'),
}, CODES_LISTES);

export async function creer(f: FormData): Promise<void> {
  const type = champ(f, 'type');
  const retour = `/marketing/contenu/nouveau?type=${(TYPES_CONTENU as readonly string[]).includes(type) ? type : ''}`;
  const m = await garde();
  if (typeof m === 'string') redirect(`${retour}&refus=${m}`);
  const b = briefDe(f);
  if (!b.ok) redirect(`${retour}&refus=${b.refus}`);
  const r = await creerContenu(base().db, { role: m.role, auteur: m.adresse, type, titre: champ(f, 'titre').trim() || b.brief.sujet.slice(0, 200), brief: b.brief });
  if (!r.ok) redirect(`${retour}&refus=${r.refus}`);
  redirect(`/marketing/contenu/${r.id}`);
}

export async function agir(f: FormData): Promise<void> {
  const id = champ(f, 'contenu');
  if (!ID.test(id)) redirect('/marketing/contenu');
  const page = `/marketing/contenu/${id}`;
  const m = await garde();
  if (typeof m === 'string') redirect(`${page}?refus=${m}`);
  const { db } = base();
  const c = await lireContenu(db, Number(id));
  if (c === null) notFound();
  const b = briefDe(f);
  if (!b.ok) redirect(`${page}?refus=${b.refus}`);
  const texte = { titre: champ(f, 'titre'), corps: champ(f, 'corps'), titreSeo: champ(f, 'titre_seo') || null, descriptionSeo: champ(f, 'description_seo') || null };
  const shopify = contexteShopify();
  const geste = champ(f, 'geste');
  // Le brief et le texte saisis sont enregistrés d'abord (aucun travail perdu si l'agent échoue) ; un texte vide garde le titre seul.
  const corpsVide = texte.corps.trim() === '';
  const s = await enregistrerSaisie({ db, shopify }, { role: m.role, auteur: m.adresse, id: c.id, brief: b.brief, texte: corpsVide ? { ...texte, corps: c.texte.corps } : texte });
  if (!s.ok && !(corpsVide && s.refus === 'texte_invalide')) redirect(`${page}?refus=${s.refus}`);
  if (!(GESTES_CONTENU as readonly string[]).includes(geste)) redirect(`${page}?fait=enregistre`);
  const p = await produire({ db, client: clientAnthropic, shopify }, { role: m.role, auteur: m.adresse, id: c.id, geste: geste as GesteContenu, texte: corpsVide ? null : texte });
  redirect(p.ok ? `${page}?fait=${geste}` : `${page}?refus=${p.refus}${p.codes ? `&codes=${p.codes.join(',')}` : ''}`);
}

export async function pret(f: FormData): Promise<void> {
  const id = champ(f, 'contenu');
  if (!ID.test(id)) redirect('/marketing/contenu');
  const page = `/marketing/contenu/${id}`;
  const m = await garde();
  if (typeof m === 'string') redirect(`${page}?refus=${m}`);
  const r = await rendrePret({ db: base().db, shopify: contexteShopify() }, { role: m.role, auteur: m.adresse, id: Number(id) });
  redirect(r.ok ? `${page}?fait=pret` : `${page}?refus=${r.refus}${'codes' in r && r.codes ? `&codes=${r.codes.join(',')}` : ''}`);
}

export async function archiver(f: FormData): Promise<void> {
  const id = champ(f, 'contenu');
  if (!ID.test(id)) redirect('/marketing/contenu');
  const m = await garde();
  if (typeof m === 'string') redirect(`/marketing/contenu/${id}?refus=${m}`);
  const r = await archiverContenu(base().db, { role: m.role, auteur: m.adresse, id: Number(id) });
  redirect(r.ok ? '/marketing/contenu?fait=archive' : `/marketing/contenu/${id}?refus=${r.refus}`);
}

// Checklist : lignes numérotées (code_<i>, libelle_<i>, mode_<i>, bloquante_<i>, actif_<i>, types_<i>) ; une ligne sans code ni libellé est ignorée
// (ligne vide d'ajout, ou exigence retirée en vidant ses champs).
export async function enregistrerChecklistAction(f: FormData): Promise<void> {
  const page = '/marketing/contenu/checklist';
  const m = await garde();
  if (typeof m === 'string') redirect(`${page}?refus=${m}`);
  const version = champ(f, 'version');
  if (!/^\d{1,6}$/.test(version)) redirect(`${page}?refus=version_changee`);
  const exigences: Exigence[] = [];
  for (let i = 0; i <= EXIGENCES_MAX; i++) {
    const code = champ(f, `code_${i}`).trim();
    const libelle = champ(f, `libelle_${i}`);
    if (code === '' && libelle.trim() === '') continue;
    const mode = champ(f, `mode_${i}`);
    exigences.push({
      code, libelle, mode: ((MODES_EXIGENCE as readonly string[]).includes(mode) ? mode : 'agent') as ModeExigence,
      bloquante: champ(f, `bloquante_${i}`) === 'oui', actif: champ(f, `actif_${i}`) === 'oui',
      types: f.getAll(`types_${i}`).filter((t): t is TypeContenu => typeof t === 'string' && (TYPES_CONTENU as readonly string[]).includes(t)),
    });
  }
  const r = await enregistrerChecklist(base().db, { role: m.role, auteur: m.adresse, versionAttendue: Number(version), exigences });
  redirect(r.ok ? `${page}?fait=${r.version}` : `${page}?refus=${r.refus}${r.codes ? `&codes=${r.codes.join(',')}` : ''}`);
}
