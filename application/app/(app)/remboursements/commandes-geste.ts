'use server';
// Server Actions des actions préparées par le service (H12 b, lot F ; store/gestes.ts, règle du clic lib/gestes-ecran.ts). Session relue côté serveur,
// ouvertes à toute personne autorisée (équipe ou administration) ; hors liste : renvoi vers /connexion avant toute lecture de la base.
// - Confirmer (« Annuler la commande », « C'est fait dans Shopify », « Créer le renvoi ») : case de confirmation exigée, puis la règle du clic relue
//   (position du réglage, pause, envois depuis l'application ; H13 : aucune preuve ne ferme un clic) ; fermée : rien n'est écrit, le motif revient à
//   l'écran. Une fiche née en automatique et restée sans clic (porte automatique fermée) se confirme par la même action (correction 16).
// - « Je refuse » (motif, 3 à 500 signes) et « Plus lieu d'être » (case) : toujours permis, rien ne part. « Clore : c'est vérifié » (case) sur une fiche
//   « À vérifier » passe par la même action (store/gestes.ts classerGesteSansObjet), retour `verifie`.
// - Constat (« Futurlog a fait le changement », « Futurlog dit que c'est trop tard », « Je reprends la main ») : « Futurlog a fait » passe par la même
//   règle (pour une adresse, il mène à l'attente du transporteur, puis à la réponse) ; les deux autres ne font rien partir. « Je reprends la main »
//   vaut aussi sur une étape qui attend (annulation à faire dans Shopify, transporteur, renvoi) : toujours permis, la fiche se clôt sans passage.
// L'application n'appelle ni Shopify ni Futurlog : un clic écrit l'état en base puis lance un passage `manuels` (lib/declencheur.ts, intention
// journalisée avant l'appel, comme l'envoi manuel) ; c'est jobs/actions.ts qui relit tout puis agit. Sans jeton de déclenchement : le créneau suivant.
// Retour par `?action=<code>` (liste fermée, components/fiche-geste.tsx).
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../auth.ts';
import { base } from '../../../lib/base.ts';
import { jetonDeclencheur, lancerPassage } from '../../../lib/declencheur.ts';
import { clicDeFiche, clicPermis, reglagesClicDe } from '../../../lib/gestes-ecran.ts';
import type { ReglagesClic } from '../../../lib/gestes-ecran.ts';
import { CONSTATS_GESTE } from '../../../../core/gestes.ts';
import type { ConstatGeste, TypeGeste } from '../../../../core/gestes.ts';
import { reglagesEnvoiManuel } from '../../../../store/db.ts';
import { classerGesteSansObjet, confirmerGeste, constaterGeste, lireGeste, refuserGeste } from '../../../../store/gestes.ts';
import type { IssueClic } from '../../../../store/gestes.ts';
import { journaliserLancementManuel, noterIssueLancement, reglagesAffiches, roleDe } from '../../../../store/reglages.ts';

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
const entier = (f: FormData, nom: string): number | null => {
  const v = champ(f, nom);
  return /^\d{1,9}$/.test(v) ? Number(v) : null;
};
// Retour : la liste ou la page d'une demande, jamais une adresse libre.
const retourDe = (f: FormData): string => {
  const r = champ(f, 'retour');
  return /^\/(remboursements|dossiers\/\d{1,9})$/.test(r) ? r : '/remboursements';
};
const codeDe = (r: IssueClic, ok: string): string => (r.ok ? ok : r.code === 'simule' ? 'essai' : r.code === 'motif' ? 'motif_invalide' : r.code === 'constat' ? 'constat_inconnu' : r.code === 'auteur' ? 'introuvable' : r.code);

// Réglages relus juste avant d'écrire ; lecture en échec : null (la règle refuse, rien n'est écrit).
async function reglagesClic(type: TypeGeste): Promise<ReglagesClic | null> {
  try {
    const { db } = base();
    const [r, m] = await Promise.all([reglagesAffiches(db), reglagesEnvoiManuel(db)]);
    return reglagesClicDe(type, r, m); // les mêmes réglages que la fiche (lib/gestes-ecran.ts)
  } catch {
    return null;
  }
}

// Passage `manuels` après un clic qui fait avancer une action : rend vrai si GitHub l'a accepté (sinon le créneau suivant s'en charge).
async function lancerManuels(auteur: string): Promise<boolean> {
  const jeton = jetonDeclencheur(process.env);
  if (jeton === null) return false;
  const { db } = base();
  const id = await journaliserLancementManuel(db, { auteur });
  const issue = await lancerPassage(jeton, 'manuels');
  await noterIssueLancement(db, id, issue);
  return issue === 'accepte';
}

async function clic(f: FormData, faire: (id: number, auteur: string) => Promise<string>): Promise<never> {
  const auteur = await membre();
  const retour = retourDe(f);
  const id = entier(f, 'id');
  if (id === null) redirect(`${retour}?action=introuvable`);
  const code = await faire(id, auteur);
  revalidatePath('/', 'layout');
  redirect(`${retour}?action=${code}`); // hors de tout try : redirect lève NEXT_REDIRECT
}

export async function confirmerAction(f: FormData): Promise<void> {
  await clic(f, async (id, auteur) => {
    if (champ(f, 'confirme') !== 'oui') return 'confirmation_requise';
    const { db } = base();
    const g = await lireGeste(db, id);
    if (g === null) return 'introuvable';
    if (g.simule) return 'essai';
    // H13 (correction 16) : une fiche née en automatique sans clic se confirme seulement quand la porte automatique est fermée à l'instant
    // (lib/gestes-ecran.ts clicDeFiche) ; porte ouverte, le service s'en charge seul : aucun clic n'est pris.
    if (g.etat !== 'a_confirmer' && !(g.etat === 'confirme' && g.confirmePar === null)) return 'deja';
    const permis = clicDeFiche(g, await reglagesClic(g.type));
    if (permis === null) return 'deja';
    if (!permis.permis) return permis.motif;
    if (g.etat === 'confirme' && permis.confirmer !== true) return 'deja';
    const r = await confirmerGeste(db, id, auteur);
    if (!r.ok) return codeDe(r, 'confirme');
    return (await lancerManuels(auteur)) ? 'confirme' : 'confirme_attente';
  });
}

export async function refuserAction(f: FormData): Promise<void> {
  await clic(f, async (id, auteur) => codeDe(await refuserGeste(base().db, id, auteur, champ(f, 'motif')), 'refuse'));
}

export async function sansObjetAction(f: FormData): Promise<void> {
  await clic(f, async (id, auteur) => {
    if (champ(f, 'confirme') !== 'oui') return 'confirmation_requise';
    const r = await classerGesteSansObjet(base().db, id, auteur);
    return r.ok && r.geste.detail === 'ambigu_verifie' ? 'verifie' : codeDe(r, 'sans_objet');
  });
}

export async function constaterAction(f: FormData): Promise<void> {
  await clic(f, async (id, auteur) => {
    const constat = champ(f, 'constat');
    if (!(CONSTATS_GESTE as readonly string[]).includes(constat)) return 'constat_inconnu';
    const { db } = base();
    const g = await lireGeste(db, id);
    if (g === null) return 'introuvable';
    if (g.simule) return 'essai';
    if (constat === 'futurlog_fait') {
      const permis = clicPermis(g.type, g.etape, 'futurlog_fait', await reglagesClic(g.type));
      if (!permis.permis) return permis.motif;
    }
    const r = await constaterGeste(db, id, auteur, constat as ConstatGeste);
    if (!r.ok) return codeDe(r, 'constat');
    // Revue H13 (M10) : reprise sur une étape qui attendait (fiche close tout de suite) : rien à faire avancer, aucun passage lancé.
    if (r.geste.etat === 'sans_objet') return 'constat';
    return (await lancerManuels(auteur)) ? 'constat' : 'constat_attente';
  });
}
