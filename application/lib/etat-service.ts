// État du service et compteurs du menu, en données pures (rendus par components/etat-service.tsx, testés par lib/etat-service.spec.ts).
// Une valeur illisible s'écrit « illisible » en famille échec, jamais une position supposée ; seul l'arrêt actif, un disjoncteur ouvert
// ou une lecture en échec prennent la famille échec. Le store n'est importé qu'en type : le module se charge sans base.
import type { Lu, ReglagesLus } from '../../store/tableau.ts';
import { MODE_PASSAGE, libelleFlux } from './libelles.ts';
import type { Famille } from './libelles.ts';

export interface Marque { cle: string; nom: string; texte: string; famille: Famille; detail?: string }

export function rendu<T>(lu: Lu<T>, f: (v: T) => { texte: string; famille: Famille }): { texte: string; famille: Famille; detail?: string } {
  return 'valeur' in lu ? f(lu.valeur) : { texte: 'illisible', famille: 'etat-echec', detail: lu.illisible };
}

// Trois marques toujours (arrêt, envoi réel, mode des passages planifiés), puis une par disjoncteur ouvert ou illisible : un disjoncteur
// fermé n'est pas écrit, la barre reste courte quand tout va bien.
export function marquesEtat(r: ReglagesLus): Marque[] {
  const marques: Marque[] = [
    { cle: 'arret', nom: 'Arrêt', ...rendu(r.arret, (v) => (v ? { texte: 'oui', famille: 'etat-echec' as const } : { texte: 'non', famille: 'etat-ombre' as const })) },
    { cle: 'envoi', nom: 'Envoi réel', ...rendu(r.envoiActif, (v) => (v ? { texte: 'actif', famille: 'etat-envoi' as const } : { texte: 'coupé', famille: 'etat-ombre' as const })) },
    { cle: 'mode', nom: 'Mode', ...rendu(r.modeCron, (v) => (Object.hasOwn(MODE_PASSAGE, v) ? { texte: MODE_PASSAGE[v].libelle, famille: MODE_PASSAGE[v].famille } : { texte: 'illisible', famille: 'etat-echec' as const })) },
  ];
  for (const f of r.flux) {
    const d = rendu(f.disjoncteur, (v) => ({ texte: v === 'ferme' ? 'fermé' : 'ouvert', famille: v === 'ferme' ? 'etat-envoi' as const : 'etat-echec' as const }));
    if (d.texte !== 'fermé') marques.push({ cle: `disjoncteur_${f.flux}`, nom: `Disjoncteur ${libelleFlux(f.flux)}`, ...d });
  }
  return marques;
}

// Compteur d'une ligne du menu : rien à zéro, « ? » en famille échec si la lecture a échoué (jamais un zéro supposé).
export type Compteurs = { urgentes: number; alertes: number } | null;
export function compteurAffiche(c: Compteurs, de: 'urgentes' | 'alertes'): { texte: string; libelle: string; famille: Famille } | null {
  if (c === null) return { texte: '?', libelle: 'compteur illisible', famille: 'etat-echec' };
  const n = c[de];
  if (!Number.isFinite(n) || n < 0) return { texte: '?', libelle: 'compteur illisible', famille: 'etat-echec' };
  if (n === 0) return null;
  const s = n > 1 ? 's' : '';
  return de === 'urgentes'
    ? { texte: String(n), libelle: `${n} exception${s} urgente${s} sur 7 jours`, famille: 'etat-echec' }
    : { texte: String(n), libelle: `${n} alerte${s} non acquittée${s}`, famille: 'etat-attention' };
}
