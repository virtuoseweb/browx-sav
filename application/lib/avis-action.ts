// Corps de la Server Action « donnerAvis » (app/(app)/dossiers/[id]/commandes-avis.ts) : tout sauf la session et la redirection, pour être exécuté par
// un test sur base réelle (lib/avis-action.spec.ts). L'auteur vient TOUJOURS de la session relue par l'action (`auteur`), jamais du formulaire ; la carte
// doit être l'une de celles de la demande affichée (ses conversations), sinon refus `cible_inconnue` sans écriture. Rien ne part dehors.
// Retour : l'adresse de la page de la demande, ancrée sur le bloc d'avis de la carte ; sur un refus, ce qu'il aurait fallu faire (liste fermée)
// revient par l'adresse pour rouvrir la correction, jamais la note (texte libre).
import type { Db } from '../../store/db.ts';
import { RefusAvis, cleDeCible, ecrireAvis, lireCartes } from '../../store/revue-simulations.ts';
import { ATTENDUS } from '../../store/schema-simulations.ts';
import { dossier as vueDossier, lecteurSql } from '../../store/vue-client.ts';
import { lireId } from './filtres.ts';
import { oublierCartesAVerifier } from './simule-base.ts';

const champ = (f: FormData, nom: string): string => {
  const v = f.get(nom);
  return typeof v === 'string' ? v : '';
};

export interface IssueAction { url: string; dossierId: number | null; ecrit: boolean }

export async function traiterAvis(db: Db, auteur: string, f: FormData): Promise<IssueAction> {
  const dossierId = lireId(champ(f, 'dossier'));
  if (dossierId === null) return { url: '/dossiers', dossierId: null, ecrit: false };
  const retour = (message: string, ancre: string | null = null) => `/dossiers/${dossierId}?${message}${ancre === null ? '' : `#${ancre}`}`;
  const genre = champ(f, 'genre');
  const id = lireId(champ(f, 'id'));
  if ((genre !== 'decision' && genre !== 'simulation') || id === null) return { url: retour('avis_refus=cible_invalide'), dossierId, ecrit: false };
  const vue = await vueDossier(lecteurSql(db), dossierId);
  if (vue === null) return { url: '/dossiers', dossierId: null, ecrit: false };
  const cible = { genre, id } as const;
  const carte = `${genre}-${id}`;
  // La carte doit être de cette demande (ses conversations) : jamais un avis posé sur la carte d'une autre, ni sur une version remplacée.
  const cartes = await lireCartes(db, vue.fils);
  if (!cartes.some((c) => cleDeCible(c.cible) === cleDeCible(cible))) return { url: retour('avis_refus=cible_inconnue'), dossierId, ecrit: false };
  const attendu = champ(f, 'attendu');
  try {
    // Lot S2 : « Ce que vous auriez fait à la place » (`texte`) écrit la consigne de la personne, avec l'avis, dans la même transaction (store/revue-simulations.ts).
    const issue = await ecrireAvis(db, { auteur, cible, verdict: champ(f, 'verdict'), attendu: attendu || null, note: champ(f, 'note'), texte: champ(f, 'texte') });
    oublierCartesAVerifier(); // l'échantillon gardé par la page de la demande se relit : la carte n'y reste pas marquée
    return { url: retour(`avis=${issue}&avis_carte=${carte}`, `avis-${carte}`), dossierId, ecrit: true };
  } catch (e) {
    if (!(e instanceof RefusAvis)) throw e;
    const garde = (ATTENDUS as readonly string[]).includes(attendu) ? `&avis_attendu=${attendu}` : '';
    return { url: retour(`avis_refus=${e.code}&avis_carte=${carte}${garde}`, `avis-${carte}`), dossierId, ecrit: false };
  }
}
