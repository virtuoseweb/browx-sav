'use server';
// Server Actions des modèles (docs/application.md §2, phase 7, lot L5a). Chacune relit la session côté serveur (une action se poste sans la
// page). Règles (validation par le parseur, transaction, journal) dans store/modeles.ts ; ici, l'appel et la redirection. Aperçu : rendu
// du contenu saisi sur des variables d'exemple fictives, par le parseur du moteur, sans rien écrire. Aucun appel à un LLM.
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../auth.ts';
import { base } from '../../../lib/base.ts';
import { DOSSIER_MODELES_APP } from '../../../lib/dossier-modeles.ts';
import { controleTexte, estCodeEquipe, messageRefus, recollerTexte, refusTexteEquipe, texteReserveAdmin } from '../../../lib/modeles.ts';
import { ErreurModele, VARIABLES_PERMISES, empreinteModele, estCodeModele, rendreExemple, validerModele } from '../../../../core/modeles.ts';
import { RefusModele, contenuActif, enregistrerModele, revenirAuFichier, revenirAVersion } from '../../../../store/modeles.ts';
import type { IssueModele } from '../../../../store/modeles.ts';
import { FLUX_DU_CODE } from '../../../../store/db.ts';
import { reglagesAffiches, roleDe } from '../../../../store/reglages.ts';
import type { Role } from '../../../../store/reglages.ts';

// Édition permise à toute adresse autorisée (Brow.X écrit ses modèles), sauf quand le sujet du texte est réglé pour répondre seul : un texte
// modifié partirait sans relecture, l'enregistrement est alors réservé à l'administration (arbitrage de la contre-revue U7, garde ci-dessous).
async function membre(): Promise<{ adresse: string; role: Role }> {
  const session = await auth();
  const adresse = session?.user?.email ?? '';
  const role = roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN);
  if (role === null) redirect('/connexion');
  return { adresse, role };
}

// Réservé à l'administration pour ce code ? null : permis. Codes F (tickets) : pas de sujet, la règle ne s'applique pas.
async function reserve(code: string, role: Role): Promise<'envoi' | 'illisible' | null> {
  if (role === 'admin' || !estCodeEquipe(code)) return null;
  const r = await reglagesAffiches(base().db).catch(() => ({}));
  return texteReserveAdmin(r, FLUX_DU_CODE[code] ?? null);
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
  const { adresse: auteur, role } = await membre();
  const code = champ(f, 'code');
  if (await reserve(code, role) !== null) redirect(`/modeles/${encodeURIComponent(code)}?refus=reserve_admin`);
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
  const { adresse: auteur, role } = await membre();
  const code = champ(f, 'code');
  if (await reserve(code, role) !== null) redirect(`/modeles/${encodeURIComponent(code)}?refus=reserve_admin`);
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

// --- Lot U7 : enregistrement par l'équipe (docs/ux-equipe.md §3.8 bis) ---
// Le formulaire ne porte que le texte envoyé (`corps`, variables en `{nom}`) : jamais un .md complet venu du navigateur. Le serveur relit le .md actif,
// vérifie qu'il est bien celui de l'ouverture de la page (`attendue`), y recolle le texte, puis enregistre par le magasin (parseur, verrou, journal),
// comme l'éditeur complet. Le texte ne peut pas fermer son bloc (recollerTexte : aucune suite ```, le reste du .md identique à l'actif) ; T3 garde
// un seul n° (controleTexte). Réussite : retour à la page (nouvelle version chargée). Refus : rendu en mots dans l'éditeur, le texte tapé reste.
export interface EtatTexte { refus: string | null }

export async function enregistrerTexte(_avant: EtatTexte, f: FormData): Promise<EtatTexte> {
  const { adresse: auteur, role } = await membre();
  const code = champ(f, 'code');
  if (!estCodeModele(code) || !estCodeEquipe(code)) return { refus: refusTexteEquipe('code_inconnu', null, []) };
  const permises = VARIABLES_PERMISES[code];
  const reserveAdmin = await reserve(code, role);
  if (reserveAdmin !== null) return { refus: refusTexteEquipe('reserve_admin', reserveAdmin, permises) };
  if (champ(f, 'confirme') !== 'oui') return { refus: refusTexteEquipe('confirmation_requise', null, permises) };
  const corps = champ(f, 'corps').replace(/\r\n?/g, '\n');
  // Le parseur accepte un gabarit vide : un texte vide n'est jamais une réponse.
  if (corps.trim() === '') return { refus: refusTexteEquipe('modele_invalide', 'texte_trop_long:contenu', permises) };
  const controle = controleTexte(code, corps);
  if (controle !== null) return { refus: refusTexteEquipe(controle, null, permises) };
  const attendue = champ(f, 'attendue');
  let cible: string;
  try {
    const { db } = base();
    const actif = await contenuActif(db, code, DOSSIER_MODELES_APP);
    if (empreinteModele(actif) !== attendue) throw new RefusModele('version_changee');
    const recolle = recollerTexte(actif, corps);
    if ('refus' in recolle) return { refus: refusTexteEquipe(recolle.refus === 'texte_cloture' ? 'texte_cloture' : 'modele_invalide', recolle.refus === 'texte_cloture' ? null : 'modele_illisible', permises) };
    const r = await enregistrerModele(db, { auteur, code, contenu: recolle.contenu, attendue }, DOSSIER_MODELES_APP);
    cible = `/modeles/${code}?${issueEnRecherche(r)}`;
  } catch (e) {
    if (!(e instanceof RefusModele)) throw e;
    return { refus: refusTexteEquipe(e.code, e.detail, permises) };
  }
  redirect(cible); // hors du try : redirect lève NEXT_REDIRECT
}
