'use server';
// Server Actions du lot L15 (docs/application.md §3) : « Prendre la main » et « Rendre au service » sur un fil ou sur tous les fils d'un dossier.
// Ouvertes à toute l'équipe connectée (ce qui arrête le service) ; session relue côté serveur. Les règles, la transaction et le journal sont dans
// store/reglages.ts (prendreLaMain, rendreAuService) ; ici, seulement l'appel et la redirection.
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../../auth.ts';
import { base } from '../../../../lib/base.ts';
import { resoudreFil } from '../../../../lib/demandes-base.ts';
import { RefusMain, RefusReglage, prendreLaMain, rendreAuService, roleDe } from '../../../../../store/reglages.ts';
import { dossier as vueDossier, lecteurSql } from '../../../../../store/vue-client.ts';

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

async function geste(f: FormData, ecrire: typeof prendreLaMain, ok: string): Promise<void> {
  const auteur = await membre();
  const v = champ(f, 'dossier');
  if (!/^\d{1,9}$/.test(v)) redirect('/dossiers');
  const dossierId = Number(v);
  const retour = `/dossiers/${dossierId}`;
  const { db } = base();
  const vue = await vueDossier(lecteurSql(db), dossierId);
  if (vue === null) redirect(`${retour}?refus=dossier_inconnu`);
  // « tous » : chaque fil du dossier, un à un ; le premier refus s'arrête là (les fils déjà traités le restent, journalisés). Un fil posté par
  // son empreinte (page de l'équipe, jamais l'identifiant Gmail) est résolu parmi les fils du dossier ; inconnu, il part tel quel et le magasin refuse.
  const poste = champ(f, 'fil');
  const cibles = poste === 'tous' ? vue.fils : [resoudreFil(vue.fils, poste) ?? poste];
  let cible = `${retour}?main=${ok}`;
  try {
    for (const filId of cibles) await ecrire(db, { auteur, filId, dossierId });
  } catch (e) {
    if (e instanceof RefusMain) cible = `${retour}?refus=main_${e.code}`;
    else if (e instanceof RefusReglage) cible = `${retour}?refus=${e.code}`;
    else throw e;
  }
  revalidatePath('/', 'layout');
  redirect(cible); // hors du try : redirect lève NEXT_REDIRECT
}

export async function prendre(f: FormData): Promise<void> {
  return geste(f, prendreLaMain, 'prise');
}

export async function rendre(f: FormData): Promise<void> {
  return geste(f, rendreAuService, 'rendue');
}
