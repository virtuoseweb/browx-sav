// Garde de l'Espace Simon posée au niveau du segment (comme couts-ia/) : le layout se rend hors de la frontière de `loading.tsx`, donc la redirection
// du rôle équipe part avant tout flux. La page garde aussi son `await exigerAdmin()`.
import type { ReactNode } from 'react';
import { exigerAdmin } from '../../../lib/role.ts';

export default async function GardeEspaceSimon({ children }: { children: ReactNode }) {
  await exigerAdmin();
  return children;
}
