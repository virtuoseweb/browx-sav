// Ligne du journal des réglages en phrases (page Réglages) : ce qui a changé et l'issue, par clé, sans code ; les valeurs brutes restent en
// infobulle (docs/design.md §7). Un code inconnu est écrit tel quel, jamais deviné.
import { CLE_CAMPAGNE_JOURNAL, CLE_LANCEMENT, CLE_LEVEE_MANUEL, CLE_RELANCE_FIL, MOTIF_VERIFICATIONS } from '../../store/reglages.ts';
import { MODE_PASSAGE, STATUT_ENVOI_MANUEL, TYPE_CAMPAGNE } from './libelles.ts';

export interface LigneJournal { cle: string; avant: string | null; apres: string; motif: string | null }

const mode = (m: string): string => (Object.hasOwn(MODE_PASSAGE, m) ? MODE_PASSAGE[m as keyof typeof MODE_PASSAGE].libelle : m);
const manuel = (s: string): string => (Object.hasOwn(STATUT_ENVOI_MANUEL, s) ? STATUT_ENVOI_MANUEL[s as keyof typeof STATUT_ENVOI_MANUEL].libelle : s);

// Valeur d'un réglage en clair.
function valeur(cle: string, v: string): string {
  if (cle === 'interrupteur_arret') return v === 'oui' ? 'arrêt actif' : v === 'non' ? 'service en marche' : v;
  if (cle === 'envoi_actif' || cle === 'envoi_manuel_actif' || cle === 'alertes_actives') return v === 'oui' ? 'actif' : v === 'non' ? 'coupé' : v;
  if (cle === 'plafond_envois_passage') return /^\d+$/.test(v) ? `${v} envois` : v;
  if (cle.startsWith('mode_')) return `mode ${mode(v)}`;
  if (cle.startsWith('disjoncteur_')) return v === 'ouvert' ? 'ouvert' : v === 'ferme' ? 'fermé' : v;
  return v;
}

// Issue d'un appel à GitHub (lancement, relance, campagne) ou motif d'un changement.
function issue(motif: string | null): string | null {
  if (motif === null || motif === '') return null;
  if (motif === MOTIF_VERIFICATIONS) return 'vérifications §8.4 déclarées';
  if (motif === 'demande') return 'issue non notée';
  if (motif === 'accepte') return 'accepté par GitHub';
  if (motif === 'ambigu') return 'issue incertaine';
  if (motif.startsWith('refus_')) return `refusé par GitHub (${motif.slice('refus_'.length).replace(/_/g, ' ')})`;
  return motif;
}

export function phraseJournal(l: LigneJournal): { changement: string; motif: string | null; codes: string } {
  const codes = [`avant : ${l.avant ?? 'absent'}`, `après : ${l.apres}`, l.motif && `motif : ${l.motif}`].filter(Boolean).join(' · ');
  if (l.cle === CLE_LANCEMENT) {
    const changement = l.avant === 'envoi_manuel' && l.apres === 'manuels' ? 'Passage des messages de l\'équipe' : `Passage en ${valeur('mode_', l.apres)}`;
    return { changement, motif: issue(l.motif), codes };
  }
  if (l.cle === CLE_RELANCE_FIL) return { changement: `Fil ${(l.avant ?? '').slice(0, 8)} redécidé`, motif: issue(l.motif), codes };
  if (l.cle === CLE_LEVEE_MANUEL) {
    const n = /^ligne (\d+)$/.exec(l.motif ?? '')?.[1];
    return { changement: `Message de l'équipe${n ? ` n° ${n}` : ''} : ${manuel(l.avant ?? '')} → ${manuel(l.apres)}`, motif: 'vérifié dans Gmail, non parti', codes };
  }
  if (l.cle === CLE_CAMPAGNE_JOURNAL) {
    const [id, n] = l.apres.split(':');
    const cibles = n === undefined ? '' : `, ${n} cible${n === '1' ? '' : 's'}`;
    const changement = l.avant === 'reprise' ? `Campagne n° ${id} reprise${cibles} sans issue`
      : `Campagne n° ${id} : ${Object.hasOwn(TYPE_CAMPAGNE, l.avant ?? '') ? TYPE_CAMPAGNE[l.avant as keyof typeof TYPE_CAMPAGNE].toLowerCase() : l.avant}${cibles}`;
    return { changement, motif: issue(l.motif), codes };
  }
  return { changement: `${l.avant === null ? 'par défaut' : valeur(l.cle, l.avant)} → ${valeur(l.cle, l.apres)}`, motif: issue(l.motif), codes };
}
