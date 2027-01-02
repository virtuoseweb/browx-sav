// Pastille d'état d'un retour, dans les mots de l'équipe (lib/vocabulaire-logistique.ts) : la même sur « Colis revenus », la fiche cliente, la page d'une
// commande et celle d'une demande. Fichier à part : crm.tsx l'importe sans passer par logistique-vues.tsx (qui importe crm.tsx).
import { Marqueur } from '../lib/affichage.tsx';
import type { Famille } from '../lib/affichage.tsx';
import { etatRetour } from '../lib/logistique.ts';
import { ETAT_RETOUR } from '../lib/vocabulaire-logistique.ts';
import type { EtatRetour } from '../lib/vocabulaire-logistique.ts';

const FAMILLE_RETOUR: Readonly<Record<EtatRetour, Famille>> = { annonce: 'etat-attention', en_route: 'etat-brouillon', livre: 'etat-brouillon', en_stock: 'etat-succes', autre: 'etat-ombre' };
export const MarqueurRetour = ({ code }: { code: number | null }) => {
  const e = etatRetour(code);
  return <span data-etat-retour={e}><Marqueur famille={FAMILLE_RETOUR[e]}>{e === 'en_stock' ? `✓ ${ETAT_RETOUR[e]}` : ETAT_RETOUR[e]}</Marqueur></span>;
};
