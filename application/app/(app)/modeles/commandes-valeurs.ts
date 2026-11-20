'use server';
// Server Actions des valeurs proposées (H12 a, lot V ; magasin : store/valeurs.ts). Chacune relit la session côté serveur (une action se poste sans la
// page) : toute adresse autorisée (H11). Gestes : « C'est juste », « Enregistrer » (correction ou valeur vide renseignée), « Ne plus utiliser » (case de
// confirmation). Gardes refaites par le magasin (forme, parseur sur la phrase réelle, version vue) ; ici, la lecture du formulaire et le retour.
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../auth.ts';
import { base } from '../../../lib/base.ts';
import { DOSSIER_MODELES_APP } from '../../../lib/dossier-modeles.ts';
import { estCodeEquipe } from '../../../lib/modeles.ts';
import { codesDeValeur, estNomValeur, FORME_VALEUR, produitDeLien, REPONSES_RETIREES } from '../../../../core/valeurs.ts';
import { roleDe } from '../../../../store/reglages.ts';
import { corrigerValeur, RefusValeurProposee, retirerValeur, verifierValeur } from '../../../../store/valeurs.ts';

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
const version = (f: FormData): number => (/^\d{1,9}$/.test(champ(f, 'version')) ? Number(champ(f, 'version')) : -1);
// Page de retour : la réponse type d'où vient le geste, sinon la liste (valeurs vides) ; l'ancre ramène à la rangée de la valeur.
function retour(f: FormData, cle: string, issue: string): string {
  const code = champ(f, 'code');
  const page = code !== '' && estCodeEquipe(code) ? `/modeles/${encodeURIComponent(code)}` : '/modeles';
  return `${page}?valeur=${encodeURIComponent(issue)}&cle=${encodeURIComponent(cle)}#valeur-${encodeURIComponent(cle)}`;
}
// Valeur lue selon sa forme : un texte ; une liste (une entrée par ligne) ; des liens de produit du site (un par ligne). null : illisible.
export async function valeurDuFormulaire(cle: string, f: FormData): Promise<unknown> {
  const lignes = champ(f, 'valeur').split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '');
  const forme = FORME_VALEUR[cle];
  if (forme === 'texte') return champ(f, 'valeur');
  if (forme === 'textes') return lignes;
  if (forme === 'produits') {
    const p = lignes.map(produitDeLien);
    return p.some((x) => x === null) ? null : p;
  }
  return null;
}
const saisissable = (cle: string): boolean => estNomValeur(cle) && !codesDeValeur(cle).every((c) => Object.hasOwn(REPONSES_RETIREES, c));

async function geste(f: FormData, faire: (auteur: string, cle: string) => Promise<string>): Promise<void> {
  const auteur = await membre();
  const cle = champ(f, 'cle');
  let cible: string;
  try {
    cible = retour(f, cle, saisissable(cle) ? await faire(auteur, cle) : 'valeur_invalide');
  } catch (e) {
    if (!(e instanceof RefusValeurProposee)) throw e;
    cible = retour(f, cle, e.code);
  }
  redirect(cible); // hors du try : redirect lève NEXT_REDIRECT
}

export async function confirmerValeur(f: FormData): Promise<void> {
  await geste(f, (auteur, cle) => verifierValeur(base().db, { cle, version: version(f), auteur }));
}

export async function enregistrerValeur(f: FormData): Promise<void> {
  await geste(f, async (auteur, cle) => {
    const v = await valeurDuFormulaire(cle, f);
    if (v === null) return 'valeur_invalide';
    // Valeur vide renseignée (liste « Ce qu'il me manque ») : aucune version vue.
    const vue = champ(f, 'version') === '' ? null : version(f);
    return corrigerValeur(base().db, { cle, version: vue, valeur: v, auteur }, DOSSIER_MODELES_APP);
  });
}

export async function retirerValeurPage(f: FormData): Promise<void> {
  await geste(f, async (auteur, cle) => (champ(f, 'confirme') !== 'oui' ? 'confirmation_requise' : retirerValeur(base().db, { cle, version: version(f), auteur })));
}
