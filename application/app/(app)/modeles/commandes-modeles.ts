'use server';
// Server Actions des modèles (docs/application.md §2, phase 7, lot L5a). Chacune relit la session côté serveur (une action se poste sans la
// page). Règles (validation par le parseur, transaction, journal) dans store/modeles.ts ; ici, l'appel et la redirection. Aperçu : rendu
// du contenu saisi sur des variables d'exemple fictives, par le parseur du moteur, sans rien écrire. Aucun appel à un LLM.
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../auth.ts';
import { base } from '../../../lib/base.ts';
import { DOSSIER_MODELES_APP } from '../../../lib/dossier-modeles.ts';
import { messageRefus } from '../../../lib/modeles.ts';
import { ErreurModele, estCodeModele, rendreExemple, validerModele } from '../../../../core/modeles.ts';
import { RefusModele, enregistrerModele, revenirAuFichier, revenirAVersion } from '../../../../store/modeles.ts';
import type { IssueModele } from '../../../../store/modeles.ts';
import { roleDe } from '../../../../store/reglages.ts';

// Édition permise à toute adresse autorisée (Brow.X écrit ses modèles) ; activation réservée à l'admin quand le flux est en envoi : à
// trancher par Simon (docs/application.md).
async function membre(): Promise<string> {
  const session = await auth();
  const adresse = session?.user?.email ?? '';
  if (roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN) === null) redirect('/connexion');
  return adresse;
}

const champ = (f: FormData, nom: string): string => {
  const v = f.get(nom);
  return typeof v === 'string' ? v : '';
};

export interface EtatApercu {
  erreur: string | null;
  objet: string | null;
  corps: string | null;
  pieces: string[];
  sansNumero: string | null; // T3 : corps de la variante sans n° de commande
}

export async function apercu(_avant: EtatApercu, f: FormData): Promise<EtatApercu> {
  await membre();
  const code = champ(f, 'code');
  const contenu = champ(f, 'contenu').replace(/\r\n/g, '\n');
  const vide: EtatApercu = { erreur: null, objet: null, corps: null, pieces: [], sansNumero: null };
  if (!estCodeModele(code)) return { ...vide, erreur: messageRefus('code_inconnu', null) };
  try {
    validerModele(code, contenu, DOSSIER_MODELES_APP);
    const r = rendreExemple(code, contenu, null, DOSSIER_MODELES_APP);
    return { ...vide, objet: r.objet, corps: r.corps, pieces: r.pieces.map((p) => p.nom), sansNumero: code === 'T3' ? rendreExemple(code, contenu, 'sans_numero', DOSSIER_MODELES_APP).corps : null };
  } catch (e) {
    if (!(e instanceof ErreurModele)) throw e;
    return { ...vide, erreur: messageRefus('modele_invalide', e.detail) };
  }
}

const issueEnRecherche = (r: IssueModele): string => (r.issue === 'change' ? `fait=${r.id}` : r.issue === 'fichier' ? 'fait=fichier' : 'inchange=1');

function suite(code: string, e: unknown): string {
  if (!(e instanceof RefusModele)) throw e;
  return `/modeles/${encodeURIComponent(code)}?refus=${e.code}${e.detail === null ? '' : `&detail=${encodeURIComponent(e.detail)}`}`;
}

export async function enregistrer(f: FormData): Promise<void> {
  const auteur = await membre();
  const code = champ(f, 'code');
  if (champ(f, 'confirme') !== 'oui') redirect(`/modeles/${encodeURIComponent(code)}?refus=confirmation_requise`);
  let cible: string;
  try {
    const r = await enregistrerModele(base().db, { auteur, code, contenu: champ(f, 'contenu'), attendue: champ(f, 'attendue') }, DOSSIER_MODELES_APP);
    cible = `/modeles/${code}?${issueEnRecherche(r)}`;
  } catch (e) {
    cible = suite(code, e);
  }
  redirect(cible); // hors du try : redirect lève NEXT_REDIRECT
}

export async function revenir(f: FormData): Promise<void> {
  const auteur = await membre();
  const code = champ(f, 'code');
  const version = champ(f, 'version');
  let cible: string;
  try {
    const attendue = champ(f, 'attendue');
    const r = version === 'fichier'
      ? await revenirAuFichier(base().db, { auteur, code, attendue }, DOSSIER_MODELES_APP)
      : await revenirAVersion(base().db, { auteur, code, id: /^\d{1,9}$/.test(version) ? Number(version) : -1, attendue }, DOSSIER_MODELES_APP);
    cible = `/modeles/${code}?${issueEnRecherche(r)}`;
  } catch (e) {
    cible = suite(code, e);
  }
  redirect(cible);
}
