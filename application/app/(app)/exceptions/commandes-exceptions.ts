'use server';
// Server Actions des exceptions (lot L11, docs/application.md §3) : « Marquer traitée » et « Rouvrir ». Elles relisent la session côté serveur (une
// action se poste sans passer par la page : ni le proxy ni le layout ne la protègent seuls). Rien ne part dehors : toute adresse autorisée peut le
// faire. Les règles (id, décision d'exception, idempotence, journal) sont dans store/traitement.ts. Le retour se reconstruit de listes fermées
// (page de départ, période, onglet, id), jamais d'une adresse recopiée du formulaire.
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../auth.ts';
import { base } from '../../../lib/base.ts';
import { gesteGroupe } from '../../../lib/demandes-base.ts';
import { lireId, lireParametresFile } from '../../../lib/filtres.ts';
import { RefusTraitement, marquerTraitee, rouvrirException } from '../../../../store/traitement.ts';

async function membre(): Promise<string> {
  const session = await auth();
  const adresse = session?.user?.email ?? '';
  if (!autorisee(adresse)) redirect('/connexion');
  return adresse;
}

const champ = (f: FormData, nom: string): string => {
  const v = f.get(nom);
  return typeof v === 'string' ? v : '';
};

// Page de retour : le dossier (n° validé) ou la liste (période et onglet validés). Le message passe par `traitee=` ou `refus=` (codes courts).
function retour(f: FormData, message: string): string {
  const dossierId = champ(f, 'retour') === 'dossier' ? lireId(champ(f, 'dossier')) : null;
  if (dossierId !== null) return `/dossiers/${dossierId}?${message}`;
  const { periode } = lireParametresFile({ periode: champ(f, 'periode') });
  const etat = champ(f, 'etat') === 'toutes' ? '&etat=toutes' : '';
  return `/exceptions?periode=${periode}${etat}&${message}`;
}

// Lot U4 : la page d'une demande pose TOUTES ses décisions en attente (champ `decision` répété) : « C'est réglé » règle la demande, pas une seule de
// ses décisions. Chaque id est validé ; un id invalide refuse tout, avant toute écriture. Contre-revue : les écritures se font dans UNE transaction
// (tout ou rien) ; une décision qui n'est plus une exception est passée (les autres comptent) ; l'issue est « fait » dès qu'une décision a changé,
// le refus seulement si toutes ont été refusées ; la page se relit dans tous les cas. Une seule décision (/exceptions) : comme avant.
async function geste(f: FormData, agir: typeof marquerTraitee, cle: 'traitee' | 'rouverte'): Promise<void> {
  const auteur = await membre();
  const lus = f.getAll('decision').map((v) => lireId(typeof v === 'string' ? v : undefined));
  let cible: string;
  if (lus.length === 0 || lus.some((id) => id === null)) cible = retour(f, 'refus=id_invalide');
  else {
    const ids = [...new Set(lus as number[])];
    try {
      const { changees, refus } = await gesteGroupe(base().db, agir, auteur, ids);
      cible = refus.length === ids.length ? retour(f, `refus=${refus[0]}`) : retour(f, `${cle}=${changees > 0 ? 'fait' : 'inchange'}`);
    } catch (e) {
      if (!(e instanceof RefusTraitement)) throw e;
      cible = retour(f, `refus=${e.code}`);
    }
    revalidatePath('/', 'layout'); // la pastille du menu et les cartes se relisent (le layout ne se rend pas de nouveau à la redirection)
  }
  redirect(cible); // hors du try : redirect lève NEXT_REDIRECT
}

export async function traiter(f: FormData): Promise<void> {
  await geste(f, marquerTraitee, 'traitee');
}

export async function rouvrir(f: FormData): Promise<void> {
  await geste(f, rouvrirException, 'rouverte');
}
