'use server';
// Server Actions des modèles (docs/application.md §2, phase 7, lot L5a). Chacune relit la session côté serveur (une action se poste sans la
// page). Règles (validation par le parseur, transaction, journal) dans store/modeles.ts ; ici, l'appel et la redirection. Aperçu : rendu
// du contenu saisi sur des variables d'exemple fictives, par le parseur du moteur, sans rien écrire. Aucun appel à un LLM.
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../auth.ts';
import { base } from '../../../lib/base.ts';
import { DOSSIER_MODELES_APP } from '../../../lib/dossier-modeles.ts';
import { retourCanvas } from '../../../lib/canvas.ts';
import { avecSignature, controleTexte, estCodeEquipe, marqueursDuTexte, messageRefus, recollerTexte, refusTexteEquipe, remplirMarqueurs, valeurRefusee } from '../../../lib/modeles.ts';
import { ErreurModele, VARIABLES_PERMISES, empreinteModele, estCodeModele, marqueursDe, rendreExemple, texteEnvoye, validerModele } from '../../../../core/modeles.ts';
import type { CodeModele } from '../../../../core/modeles.ts';
import { RefusModele, contenuActif, enregistrerModele, revenirAuFichier, revenirAVersion, validationUtile, validerTexteEnVigueur } from '../../../../store/modeles.ts';
import type { IssueModele } from '../../../../store/modeles.ts';
import { appliquerValeurs, controlerValeur, estNomValeur, FORME_VALEUR, REPONSES_RETIREES } from '../../../../core/valeurs.ts';
import { lireValeursUtilisables } from '../../../../store/valeurs-lecture.ts';
import { roleDe } from '../../../../store/reglages.ts';
import type { Role } from '../../../../store/reglages.ts';

// Édition permise à toute adresse autorisée, même quand le sujet du texte répond seul (décision H11 de Simon, 2026-11-17, qui lève l'arbitrage U7) :
// l'enregistrement vaut validation (store/modeles.ts : validee_par, validee_le), journalisé, avec retour à la version précédente.
async function membre(): Promise<{ adresse: string; role: Role }> {
  const session = await auth();
  const adresse = session?.user?.email ?? '';
  const role = roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN);
  if (role === null) redirect('/connexion');
  return { adresse, role };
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

// Tickets Futurlog (F1 à F7) : administration seulement, pour toute action d'écriture (revue de la tranche 3a : une action serveur se poste sans la page).
const permis = (role: Role, code: string): boolean => role === 'admin' || estCodeEquipe(code);

// Réponse retirée (registre, décision V-T85, revue adverse du lot V) : aucune écriture par l'équipe, par AUCUNE action (enregistrerTexte, apercuTexte,
// validerTexte, et l'éditeur complet enregistrer et revenir : vérification du lot V) ; seule l'administration garde l'éditeur complet et le retour à une
// version, pour la réécriture par Simon (T85-MARQUES-VENDUES).
const retiree = (code: string): boolean => Object.hasOwn(REPONSES_RETIREES, code);
const refusRetiree = (role: Role, code: string): boolean => role !== 'admin' && retiree(code);

// Vérification du lot V (V3) : une valeur du catalogue ne s'écrit que dans sa case « à renseigner », où elle passe controlerValeur (montant « 14,99 € »,
// donnée personnelle). Son marqueur, présent dans le texte en vigueur, ne disparaît donc pas du texte posté par l'équipe (remplacé à la main ou phrase
// retirée), sauf rempli par sa case (`remplies`). Comparaison sur le texte envoyé (bloc et objet), pas sur le .md entier. Texte illisible : le magasin le refuse.
function horsCase(code: CodeModele, actif: string, apres: string, remplies: ReadonlySet<string>): boolean {
  try {
    const restants = new Set(marqueursDe(texteEnvoye(code, apres)));
    return marqueursDe(texteEnvoye(code, actif)).some((n) => estNomValeur(n) && !restants.has(n) && !remplies.has(n));
  } catch (e) {
    if (e instanceof ErreurModele) return false;
    throw e;
  }
}

export async function enregistrer(f: FormData): Promise<void> {
  const { adresse: auteur, role } = await membre();
  const code = champ(f, 'code');
  if (!permis(role, code)) redirect('/modeles');
  if (refusRetiree(role, code)) redirect(`/modeles/${encodeURIComponent(code)}?refus=reponse_retiree`);
  if (champ(f, 'confirme') !== 'oui') redirect(`/modeles/${encodeURIComponent(code)}?refus=confirmation_requise`);
  const contenu = champ(f, 'contenu');
  if (role !== 'admin' && estCodeModele(code) && horsCase(code, await contenuActif(base().db, code, DOSSIER_MODELES_APP), contenu, new Set())) redirect(`/modeles/${encodeURIComponent(code)}?refus=valeur_hors_case`);
  let cible: string;
  try {
    const r = await enregistrerModele(base().db, { auteur, code, contenu, attendue: champ(f, 'attendue') }, DOSSIER_MODELES_APP);
    // Éditeur complet ouvert depuis le canvas d'un flux (tickets Futurlog) : retour au canvas ; un refus reste rendu par la page du texte.
    cible = retourCanvas(champ(f, 'origine'), code, r.issue === 'inchange' ? 'identique' : 'enregistre') ?? `/modeles/${code}?${issueEnRecherche(r)}`;
  } catch (e) {
    cible = suite(code, e);
  }
  redirect(cible); // hors du try : redirect lève NEXT_REDIRECT
}

export async function revenir(f: FormData): Promise<void> {
  const { adresse: auteur, role } = await membre();
  const code = champ(f, 'code');
  if (!permis(role, code)) redirect('/modeles');
  if (refusRetiree(role, code)) redirect(`/modeles/${encodeURIComponent(code)}?refus=reponse_retiree`);
  const version = champ(f, 'version');
  let cible: string;
  try {
    const attendue = champ(f, 'attendue');
    const r = version === 'fichier'
      ? await revenirAuFichier(base().db, { auteur, code, attendue }, DOSSIER_MODELES_APP)
      : await revenirAVersion(base().db, { auteur, code, id: /^\d{1,9}$/.test(version) ? Number(version) : -1, attendue }, DOSSIER_MODELES_APP);
    cible = `/modeles/${code}?${issueEnRecherche(r)}${r.issue === 'change' ? '&revenu=1' : ''}`;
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

// Contrôles communs à l'enregistrement et à l'aperçu de l'équipe (MODELES-APERCU-EQUIPE) : valeurs saisies, texte vide, contrôle du texte.
function texteSaisi(code: keyof typeof VARIABLES_PERMISES, f: FormData): { refus: string } | { corps: string; saisies: Record<string, string> } {
  const permises = VARIABLES_PERMISES[code];
  // Valeurs à renseigner (H10) : chaque champ `valeur_<nom>` saisi remplace son marqueur ; vide, le marqueur reste (le modèle reste à compléter).
  const brut = champ(f, 'corps').replace(/\r\n?/g, '\n');
  const saisies = Object.fromEntries(marqueursDuTexte(brut).map((n) => [n, champ(f, `valeur_${n}`)]));
  // Lien saisi pour une valeur à renseigner : https seulement (revue de la tranche 3a). Une valeur retirée sans valeur : refusée par le magasin (valeur_effacee).
  // Parcours réel (2026-11-18) : longueur bornée et aucune adresse hors d'un champ de lien (valeurRefusee, lib/modeles.ts).
  const refusValeur = valeurRefusee(saisies);
  if (refusValeur !== null) return { refus: refusTexteEquipe(refusValeur, null, permises) };
  // Revue adverse du lot V (V3) : une valeur du catalogue écrite dans le texte passe les MÊMES gardes que la liste « Ce qu'il me manque » (store/valeurs.ts
  // corrigerValeur) : forme, montant écrit comme « 14,99 € », donnée personnelle. Une case laissée vide reste permise (le marqueur reste).
  for (const [nom, v] of Object.entries(saisies)) {
    if (v.trim() === '' || !estNomValeur(nom) || FORME_VALEUR[nom] !== 'texte') continue;
    const c = controlerValeur(nom, v);
    if ('refus' in c) return { refus: refusTexteEquipe(c.refus === 'valeur_lien' || c.refus === 'valeur_longue' || c.refus === 'valeur_adresse' ? c.refus : 'valeur_forme', null, permises) };
  }
  const corps = avecSignature(remplirMarqueurs(brut, saisies));
  // Le parseur accepte un gabarit vide : un texte vide n'est jamais une réponse.
  if (corps.trim() === '') return { refus: refusTexteEquipe('modele_invalide', 'texte_trop_long:contenu', permises) };
  const controle = controleTexte(code, corps);
  if (controle !== null) return { refus: refusTexteEquipe(controle, null, permises) };
  return { corps, saisies };
}
const remplies = (saisies: Record<string, string>): Set<string> => new Set(Object.keys(saisies).filter((n) => saisies[n]!.trim() !== ''));

export async function enregistrerTexte(_avant: EtatTexte, f: FormData): Promise<EtatTexte> {
  const { adresse: auteur } = await membre();
  const code = champ(f, 'code');
  if (!estCodeModele(code) || !estCodeEquipe(code)) return { refus: refusTexteEquipe('code_inconnu', null, []) };
  const permises = VARIABLES_PERMISES[code];
  if (retiree(code)) return { refus: refusTexteEquipe('reponse_retiree', null, permises) };
  if (champ(f, 'confirme') !== 'oui') return { refus: refusTexteEquipe('confirmation_requise', null, permises) };
  const saisi = texteSaisi(code, f);
  if ('refus' in saisi) return saisi;
  const { corps, saisies } = saisi;
  const attendue = champ(f, 'attendue');
  let cible: string;
  try {
    const { db } = base();
    const actif = await contenuActif(db, code, DOSSIER_MODELES_APP);
    if (empreinteModele(actif) !== attendue) throw new RefusModele('version_changee');
    const recolle = recollerTexte(actif, corps);
    if ('refus' in recolle) return { refus: refusTexteEquipe(recolle.refus === 'texte_cloture' ? 'texte_cloture' : 'modele_invalide', recolle.refus === 'texte_cloture' ? null : 'modele_illisible', permises) };
    if (horsCase(code, actif, recolle.contenu, remplies(saisies))) return { refus: refusTexteEquipe('valeur_hors_case', null, permises) };
    const r = await enregistrerModele(db, { auteur, code, contenu: recolle.contenu, attendue }, DOSSIER_MODELES_APP);
    // Parcours réel (2026-11-18, défaut 6) : des cases « À renseigner » toutes laissées vides et rien d'autre de changé disaient seulement « Rien n'a changé ».
    if (r.issue === 'inchange' && Object.keys(saisies).length > 0 && Object.values(saisies).every((v) => v.trim() === '')) return { refus: refusTexteEquipe('valeur_vide', null, permises) };
    // Éditeur ouvert depuis le canvas d'un flux (champ caché `origine`, relu contre les listes fermées) : retour au canvas, sinon à la page du texte.
    cible = retourCanvas(champ(f, 'origine'), code, r.issue === 'inchange' ? 'identique' : 'enregistre') ?? `/modeles/${code}?${issueEnRecherche(r)}`;
  } catch (e) {
    if (!(e instanceof RefusModele)) throw e;
    return { refus: refusTexteEquipe(e.code, e.detail, permises) };
  }
  redirect(cible); // hors du try : redirect lève NEXT_REDIRECT
}

// --- MODELES-APERCU-EQUIPE (lot C, 2026-11-19) : « Voir comme la cliente », avant d'enregistrer ---
// Même chemin que l'enregistrement (texte saisi, valeurs, recollage dans le .md actif, parseur du moteur), puis le rendu d'exemple de l'aperçu de
// l'administration (variables fictives). Lit le texte en vigueur, n'écrit rien : ni version, ni journal. Aucune case à cocher demandée.
export async function apercuTexte(_avant: EtatApercu, f: FormData): Promise<EtatApercu> {
  await membre();
  const code = champ(f, 'code');
  const vide: EtatApercu = { erreur: null, objet: null, corps: null, pieces: [], sansNumero: null };
  if (!estCodeModele(code) || !estCodeEquipe(code)) return { ...vide, erreur: refusTexteEquipe('code_inconnu', null, []) };
  const permises = VARIABLES_PERMISES[code];
  if (retiree(code)) return { ...vide, erreur: refusTexteEquipe('reponse_retiree', null, permises) };
  const saisi = texteSaisi(code, f);
  if ('refus' in saisi) return { ...vide, erreur: saisi.refus };
  const actif = await contenuActif(base().db, code, DOSSIER_MODELES_APP);
  const recolle = recollerTexte(actif, saisi.corps);
  if ('refus' in recolle) return { ...vide, erreur: refusTexteEquipe(recolle.refus === 'texte_cloture' ? 'texte_cloture' : 'modele_invalide', recolle.refus === 'texte_cloture' ? null : 'modele_illisible', permises) };
  if (horsCase(code, actif, recolle.contenu, remplies(saisi.saisies))) return { ...vide, erreur: refusTexteEquipe('valeur_hors_case', null, permises) };
  try {
    // Lot V (H12 a) : l'aperçu montre les valeurs proposées utilisables à leur place (même point de substitution que la validation du texte) ;
    // table absente (0051 pas jouée) : aucune valeur, l'aperçu d'avant.
    const md = appliquerValeurs(code, recolle.contenu, await lireValeursUtilisables(base().db, new Date()).catch(() => new Map<string, string>()));
    validerModele(code, md, DOSSIER_MODELES_APP);
    const r = rendreExemple(code, md, null, DOSSIER_MODELES_APP);
    return { ...vide, objet: r.objet, corps: r.corps, pieces: r.pieces.map((p) => p.nom) };
  } catch (e) {
    if (!(e instanceof ErreurModele)) throw e;
    return { ...vide, erreur: refusTexteEquipe('modele_invalide', e.detail, permises) };
  }
}

// --- Tranche 3a : valider le texte en vigueur (H11, écran « Valider ») ---
// Toute personne de l'équipe ; texte des réponses aux clientes (les tickets restent à l'administration, comme leur édition : garde `permis`).
export async function validerTexte(f: FormData): Promise<void> {
  const { adresse: auteur, role } = await membre();
  const code = champ(f, 'code');
  if (!permis(role, code)) redirect('/modeles');
  // Validation utile seulement pour la porte H8 (fiches du moteur, catalogue H10) : ailleurs elle figerait une copie du fichier (store/modeles.ts).
  if (!validationUtile(code)) redirect(`/modeles/${encodeURIComponent(code)}`);
  if (retiree(code)) redirect(`/modeles/${encodeURIComponent(code)}?refus=reponse_retiree`);
  let cible: string;
  try {
    const r = await validerTexteEnVigueur(base().db, { auteur, code, attendue: champ(f, 'attendue') }, DOSSIER_MODELES_APP);
    cible = `/modeles/${code}?valide=${r.issue}`;
  } catch (e) {
    cible = suite(code, e);
  }
  redirect(cible);
}
