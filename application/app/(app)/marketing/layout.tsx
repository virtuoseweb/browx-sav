// Garde du module Marketing (lot M1), posée au niveau du segment comme l'Espace Simon : administration seule, puis module ouvert
// (`marketing_actif` = oui) ; coupé, toute page du segment rend « introuvable ». Chaque page garde aussi son `await exigerAdmin()` et sa vérification.
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { exigerAdmin } from '../../../lib/role.ts';
import { marketingOuvert } from '../../../lib/marketing.ts';

export default async function GardeMarketing({ children }: { children: ReactNode }) {
  await exigerAdmin();
  if (!(await marketingOuvert())) notFound();
  return children;
}
