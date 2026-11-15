// Mots de la conversation d'une demande (lot « Lecture du fil ») : e-mail de la boutique qu'une cliente cite, message cité replié. Aucun import
// exécutable (lu aussi par un composant client). Les mots interdits à l'équipe (lib/mots-equipe.ts) n'y figurent pas.
import type { EnteteCitation, NatureOrigine } from './fil-citations.ts';

const MOIS_COURTS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

// « 6 nov. » ; avec l'heure « 6 nov. à 22 h 07 » (l'heure est celle de l'en-tête, non convertie).
export const dateCitee = (e: EnteteCitation | null, avecHeure = false): string | null => {
  if (e === null) return null;
  const jour = `${e.jour === 1 ? '1er' : e.jour} ${MOIS_COURTS[e.mois - 1]}`;
  return avecHeure && e.heure !== null && e.minute !== null ? `${jour} à ${e.heure} h ${String(e.minute).padStart(2, '0')}` : jour;
};

const NATURE: Record<NatureOrigine, string> = {
  facture: 'facture', expedition: 'expédition', confirmation: 'confirmation de commande', inconnue: '',
};

export const FIL = {
  voirCite: 'Voir le message cité',
  // « Elle répond à cet e-mail de la boutique (facture du 6 nov.) » ; nature inconnue : « Elle répond à un e-mail précédent (du 6 nov.) ».
  origine: (nature: NatureOrigine, date: string | null, nous: boolean): string => {
    const sujet = nous ? 'Notre message répond' : 'Elle répond';
    if (nature === 'inconnue') return `${sujet} à un e-mail précédent${date === null ? '' : ` (du ${date})`}`;
    return `${sujet} à cet e-mail de la boutique (${NATURE[nature]}${date === null ? '' : ` du ${date}`})`;
  },
  deLaPart: (nom: string): string => `De : ${nom}`,
  ecritLe: (quand: string): string => `Écrit le ${quand}`,
} as const;
