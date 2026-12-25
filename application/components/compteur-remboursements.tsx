// Compteur de « À confirmer » du menu (D7 ; remboursements à valider et actions à confirmer ; équipe et administration), monté par le layout.
// Sorti de components/etat-service.tsx pour être rendu et prouvé seul avec ses vraies lectures (lib/compteur-menu-rendu.spec.ts).
import { base } from '../lib/base.ts';
import { compteurRemboursements } from '../lib/etat-service.ts';
import { nombreAValider } from '../../store/remboursements.ts';
import { nombreAConfirmer } from '../../store/gestes.ts';
import { nombreDemandesAConfirmer } from '../lib/a-confirmer.ts';
import { attendLaCliente } from '../lib/remboursements-attente.ts';
import { PastilleCompteur } from './pastille-compteur.tsx';

// Chaque lecture est appelée dans la promesse : un échec, même levé avant toute lecture (base absente), devient « ? » et jamais « rien à confirmer ».
const lu = (lire: () => Promise<number>): Promise<number | null> => Promise.resolve().then(lire).catch(() => null);

export async function CompteurRemboursements() {
  const maintenant = new Date();
  const [n, g, d] = await Promise.all([lu(() => nombreAValider(base().db, attendLaCliente(maintenant))), lu(() => nombreAConfirmer(base().db)), lu(() => nombreDemandesAConfirmer(base().db, maintenant))]);
  return <PastilleCompteur c={compteurRemboursements(n, g, d)} donnee="remboursements" />;
}
