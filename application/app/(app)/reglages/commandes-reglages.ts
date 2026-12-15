'use server';
// Server Actions des réglages (docs/application.md §2, phase 6). Chacune relit la session et le rôle côté serveur : une action se poste
// sans passer par la page (son identifiant suffit), donc ni le proxy ni le layout ne la protègent seuls. Les règles (valeurs, sens de
// sûreté, confirmation, case §8.4, transaction et journal) sont dans store/reglages.ts ; ici, seulement l'appel et la redirection.
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../auth.ts';
import { adressesAutorisees } from '../../../lib/acces.ts';
import { base } from '../../../lib/base.ts';
import { jetonDeclencheur, lancerPassage } from '../../../lib/declencheur.ts';
import { eurosEnCentimes } from '../../../lib/actions-reglages.ts';
import { CLES_MAIL_FUTURLOG } from '../../../../core/futurlog-mail.ts';
import { CHEMIN_ECRAN, ancreDeCle, cleDeAncre, estEcranReglage, sectionDeCle } from './inventaire.ts';
import type { EcranReglage } from './inventaire.ts';
import { texteDuRefus } from './refus-reglage.ts';
import type { EtatSaisie } from './refus-reglage.ts';
import { RefusReglage, brouillonsCanoniques, changerReglage, destinatairesCanoniques, journaliserLancement, noterIssueLancement, roleDe } from '../../../../store/reglages.ts';
import type { IssueLancement, Role } from '../../../../store/reglages.ts';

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

// Retour par ancre (conception `h12/reglages-h13.md` §5) : jamais la clé dans l'URL ; le fragment mène à la rangée (`#r-<ancre>`), où le message est
// rendu sous son état ; la pause, à la tête de la page.
const fragmentDe = (cle: string, ancre: string): string => (sectionDeCle(cle) === 'haut' ? '#haut' : `#r-${ancre}`);
const retour = (cle: string, q: string, chemin: string): string => {
  const ancre = ancreDeCle(cle);
  return ancre === null ? `${chemin}?${q}=${encodeURIComponent(cle)}` : `${chemin}?${q}=${encodeURIComponent(ancre)}${fragmentDe(cle, ancre)}`;
};

// Le geste commun : relit la session, juge par le magasin, rend la cible de la redirection (jamais la saisie) et, en cas de refus, la clé et le code.
// `chemin` : l'écran qui porte le panneau « Réglages » d'où part le geste (changerDepuis) ; /reglages pour la page elle-même.
async function appliquer(f: FormData, chemin = '/reglages'): Promise<{ cible: string; cle: string; refus: string | null }> {
  const { adresse, role } = await membre();
  // Les formulaires de la page postent l'ancre (`a`) ; une ancre inconnue ne devient jamais une clé (le magasin refuse : cle_inconnue).
  const a = champ(f, 'a');
  const cle = a !== '' ? cleDeAncre(a) ?? `ancre:${a}` : champ(f, 'cle');
  try {
    // Destinataires des alertes : la saisie (une adresse par ligne) est mise sous la forme canonique que lit le moteur avant la validation du magasin.
    // H13 : un plafond d'argent se saisit en euros (champ `euros`), converti ici en centimes ; le magasin juge la valeur (lib/actions-reglages.ts).
    // Lot A2 : phrases Futurlog, une par ligne (lignes blanches et espaces de bord retirés) ; le magasin juge chaque phrase.
    const valeur = cle === 'alertes_destinataires' ? destinatairesCanoniques(champ(f, 'valeur'))
      : cle === 'brouillons_ouverts' ? brouillonsCanoniques(champ(f, 'valeur')) // lot V4 : codes saisis mis sous la forme canonique (majuscules, ordre, sans doublon)
      : CLES_MAIL_FUTURLOG.includes(cle) ? champ(f, 'valeur').split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '').join('\n')
      : cle.endsWith('_centimes') && f.get('euros') !== null ? eurosEnCentimes(champ(f, 'euros')) : champ(f, 'valeur');
    const issue = await changerReglage(base().db, {
      auteur: adresse, role, cle, valeur, confirme: champ(f, 'confirme') === 'oui', verifie: champ(f, 'verifie') === 'oui',
      // H13 : panneau « Ce qui partira seul » coché (position automatique, plafond, preuve du premier appel). Aucun chiffre de mesure n'est lu dans le
      // formulaire (falsifiable) : la page n'en affiche pas, le journal dit « aucune mesure affichée » (suite H13-PANNEAU-MESURE).
      panneau: champ(f, 'panneau') === 'oui', mesure: null,
      equipe: adressesAutorisees(process.env.ADRESSES_AUTORISEES), // alertes_destinataires : adresses de l'équipe seulement (store/reglages.ts)
    });
    return { cible: retour(cle, issue.issue === 'change' ? 'fait' : 'inchange', chemin), cle, refus: null };
  } catch (e) {
    if (!(e instanceof RefusReglage)) throw e;
    const ancre = ancreDeCle(cle);
    return { cible: ancre === null ? `${chemin}?refus=${e.code}` : `${chemin}?refus=${e.code}&a=${encodeURIComponent(ancre)}${fragmentDe(cle, ancre)}`, cle, refus: e.code };
  }
}

export async function changer(f: FormData): Promise<void> {
  const { cible } = await appliquer(f);
  revalidatePath('/', 'layout'); // la barre d'état et les pastilles du menu (layout) se relisent : sans cela, elles gardent l'état d'avant jusqu'au rechargement (lot L13)
  redirect(cible); // hors du try : redirect lève NEXT_REDIRECT
}

// Panneau « Réglages » d'un écran : le même geste (mêmes droits, même magasin, même journal), seul le retour change : l'écran d'où il part. L'écran est un
// argument lié de l'action (signé par Next) et revalidé ici : un écran inconnu retombe sur /reglages.
export async function changerDepuis(ecran: EcranReglage, f: FormData): Promise<void> {
  const chemin = estEcranReglage(ecran) ? CHEMIN_ECRAN[ecran] : '/reglages';
  const { cible } = await appliquer(f, chemin);
  revalidatePath('/', 'layout');
  redirect(cible);
}

// SAISIE-PHRASES-PERDUE : même geste pour les phrases de Futurlog, rendu à `useActionState` (formulaire client). Un refus ne redirige pas : l'état rend le
// texte posté, la case du panneau et la phrase du refus, le formulaire reste ouvert (rien dans l'URL ni dans un cookie). Un changement fait ou inchangé
// redirige comme `changer` ; une clé qui n'est pas une phrase de Futurlog garde la redirection de `changer`, refus compris.
export async function changerPhrases(etat: EtatSaisie, f: FormData): Promise<EtatSaisie> {
  const { cible, cle, refus } = await appliquer(f);
  if (refus !== null && CLES_MAIL_FUTURLOG.includes(cle)) {
    return { essai: (etat?.essai ?? 0) + 1, refus, texte: texteDuRefus(refus, cle), saisie: champ(f, 'valeur'), panneau: champ(f, 'panneau') === 'oui' };
  }
  revalidatePath('/', 'layout');
  redirect(cible);
}

export async function lancer(f: FormData): Promise<void> {
  const { adresse, role } = await membre();
  const jeton = jetonDeclencheur(process.env);
  // Lot L15 : ouvert à l'équipe ; le mode lancé reste celui en vigueur (mode_cron, seule l'administration peut l'ouvrir).
  if (jeton === null) redirect('/reglages?refus=jeton_absent');
  if (champ(f, 'confirme') !== 'oui') redirect('/reglages?refus=confirmation_requise');
  const { db } = base();
  let id: number;
  try {
    // Lot L7a : toujours le passage dans le mode en vigueur (`courant`, mode_cron en base) ; aucun mode choisi par le formulaire.
    id = await journaliserLancement(db, { auteur: adresse, role, mode: 'courant' });
  } catch (e) {
    if (!(e instanceof RefusReglage)) throw e;
    redirect(`/reglages?refus=${e.code}`);
  }
  // Intention journalisée : l'appel part une fois ; son issue (ou « ambigu ») est notée sur la même ligne.
  const issue: IssueLancement = await lancerPassage(jeton, 'courant');
  await noterIssueLancement(db, id, issue);
  revalidatePath('/', 'layout'); // la barre d'état et les pastilles du menu (layout) se relisent : sans cela, elles gardent l'état d'avant jusqu'au rechargement (lot L13)
  redirect(`/reglages?lancement=${issue}`);
}
