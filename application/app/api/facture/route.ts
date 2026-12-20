// « Voir la facture » (FACTURES-1219) : route GET en lecture seule ; la logique est dans lib/route-facture.ts. Le proxy (proxy.ts) protège /api/facture.
import { auth, autorisee } from '../../../auth.ts';
import { lireCommandeDocument } from '../../../lib/lecture-directe.ts';
import { creerGetFacture } from '../../../lib/route-facture.ts';
import { roleDe } from '../../../../store/reglages.ts';
import { modeFactures } from '../../../../store/factures.ts';
import { base } from '../../../lib/base.ts';

export const maxDuration = 30;

export const GET = creerGetFacture({
  session: async () => (await auth())?.user?.email ?? '',
  autorise: (a) => roleDe(a, autorisee(a), process.env.ADRESSES_ADMIN) !== null,
  lireCommande: (numero) => lireCommandeDocument(process.env, numero),
  mode: () => modeFactures(base().db),
});
