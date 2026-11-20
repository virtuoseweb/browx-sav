// Juge de la mesure des gestes de H12 b (lot E, conception `h12/ecritures.md` §10) : fonction pure, aucune lecture ni écriture. Il juge les fiches
// SIMULÉES (position `ombre`) contre ce que l'équipe a réellement fait de la commande, lu ailleurs (Shopify) et passé en paramètre :
//   - annulation simulée : `accord` si la commande a été annulée dans les 7 jours suivant la fiche ; sinon `desaccord`, et c'est une DIVERGENCE
//     GRAVE (le service aurait annulé une commande que l'équipe a laissée partir) ;
//   - renvoi simulé : `accord` si une commande à 0 € du même client est créée dans les 14 jours ; sinon `desaccord` ;
//   - adresse simulée : `inconnu` (aucune adresse n'est gardée ; la mesure de l'extraction, par HMAC, viendra avec l'automatique, §10) ;
//   - faits non lus pour la commande : `inconnu` (jamais un accord supposé).
// Exclusion (critique de la conception) : une commande sort du juge (`inconnu`) seulement si un geste RÉEL du service a pu produire l'issue jugée,
// c'est-à-dire un geste réel `confirme`, `attente_futurlog`, `fait`, `echec` ou `ambigu` ; sinon une annulation faite par le service deviendrait
// l'« accord » de son ombre. Un geste réel `refuse` ou `sans_objet` (la personne a dit non) et un `a_confirmer` (rien n'est parti) RESTENT jugés.
// Les fiches réelles confirmées, refusées et « sans objet » sont comptées à part : elles ne comptent jamais dans le seuil (D6, un clic sur un travail
// préparé mesure l'accord de la personne, pas un jugement indépendant). Seuil (docs/routage.md) : 0 divergence grave sur 300 fiches jugées.
// Ses chiffres ne sont pas encore montrés sur le panneau de la position automatique (reglages/cartes-actions.tsx AUCUNE_MESURE : le passage en
// automatique se fait sur la seule décision de Simon) ; ce juge ne pose jamais un réglage.
import type { EtatGeste, TypeGeste } from '../core/gestes.ts';

export type Mesure = 'accord' | 'desaccord' | 'inconnu';
export const JOURS_ANNULATION = 7;
export const JOURS_RENVOI = 14;
export const SEUIL_FICHES = 300;
const JOUR_MS = 86_400_000;
// États d'un geste réel qui ont pu produire l'issue jugée (annulation ou renvoi faits par le service).
export const ETATS_REELS_EXCLUS: readonly EtatGeste[] = ['confirme', 'attente_futurlog', 'fait', 'echec', 'ambigu'];

export interface FicheSimulee { id: number; type: TypeGeste; commande: string; creeLe: Date }
export interface GesteReel { commande: string; type: TypeGeste; etat: EtatGeste }
// Faits lus pour une commande (Shopify) : annulation et renvoi à 0 € du même client ; absent de la carte : non lus.
export interface FaitsCommande { annuleeLe: Date | null; renvoiGratuitLe: Date | null }
export interface LigneJugee { id: number; type: TypeGeste; mesure: Mesure; grave: boolean; raison: 'jugee' | 'geste_reel' | 'non_lue' | 'adresse' }
export interface Jugement {
  lignes: LigneJugee[];
  jugees: number; // accord + désaccord
  accords: number;
  desaccords: number;
  graves: number;
  inconnues: number;
  // Fiches réelles, à part (hors seuil) : confirmées (y compris celles qui ont avancé), refusées, « sans objet ».
  confirmations: { confirmees: number; refusees: number; sansObjet: number };
  seuilAtteint: boolean; // au moins SEUIL_FICHES jugées et aucune divergence grave
}

const dans = (le: Date | null, depuis: Date, jours: number): boolean =>
  le !== null && le.getTime() >= depuis.getTime() && le.getTime() - depuis.getTime() <= jours * JOUR_MS;

export function jugerGestes(simulees: readonly FicheSimulee[], reels: readonly GesteReel[], faits: ReadonlyMap<string, FaitsCommande>): Jugement {
  const exclues = new Set(reels.filter((r) => ETATS_REELS_EXCLUS.includes(r.etat)).map((r) => r.commande));
  const lignes = simulees.map((f): LigneJugee => {
    if (f.type === 'adresse') return { id: f.id, type: f.type, mesure: 'inconnu', grave: false, raison: 'adresse' };
    if (exclues.has(f.commande)) return { id: f.id, type: f.type, mesure: 'inconnu', grave: false, raison: 'geste_reel' };
    const x = faits.get(f.commande);
    if (x === undefined) return { id: f.id, type: f.type, mesure: 'inconnu', grave: false, raison: 'non_lue' };
    const accord = f.type === 'annulation' ? dans(x.annuleeLe, f.creeLe, JOURS_ANNULATION) : dans(x.renvoiGratuitLe, f.creeLe, JOURS_RENVOI);
    return { id: f.id, type: f.type, mesure: accord ? 'accord' : 'desaccord', grave: !accord && f.type === 'annulation', raison: 'jugee' };
  });
  const compte = (m: Mesure) => lignes.filter((l) => l.mesure === m).length;
  const accords = compte('accord');
  const desaccords = compte('desaccord');
  const graves = lignes.filter((l) => l.grave).length;
  const confirmees = reels.filter((r) => r.etat !== 'a_confirmer' && r.etat !== 'refuse' && r.etat !== 'sans_objet').length;
  return {
    lignes, jugees: accords + desaccords, accords, desaccords, graves, inconnues: compte('inconnu'),
    confirmations: { confirmees, refusees: reels.filter((r) => r.etat === 'refuse').length, sansObjet: reels.filter((r) => r.etat === 'sans_objet').length },
    seuilAtteint: accords + desaccords >= SEUIL_FICHES && graves === 0,
  };
}
