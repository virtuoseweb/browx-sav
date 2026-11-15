// Lecture de la livraison et du suivi d'une commande, puis rendu par livraison-vue.tsx (Lot A, 2026-11-15). Composant serveur partagé par la page
// commande et le panneau « Ce que j'ai vérifié » d'une demande.
import 'server-only';
import { etatsFuturlogDe } from '../../store/etats-futurlog.ts';
import { SourceIndisponible } from '../lib/affichage.tsx';
import { base } from '../lib/base.ts';
import { lireLivraisonShopify } from '../lib/lecture-directe.ts';
import type { Lecture } from '../lib/lecture-directe.ts';
import type { Role } from '../lib/role.ts';
import { LIVRAISON } from '../lib/vocabulaire-equipe.ts';
import type { LivraisonShopify } from '../../connectors/shopify.ts';
import { LivraisonVue } from './livraison-vue.tsx';

export type LectureLivraison = Promise<Lecture<LivraisonShopify | null>>;

// `lectureP` : la lecture Shopify déjà lancée par la page (une seule par commande) ; sans elle, le composant la lance.
// `avecFuturlog` : faux là où la page montre déjà les colis Futurlog à côté (page commande).
export async function LivraisonSuivi({ numero, role = 'admin', lectureP, avecFuturlog = true }: { numero: string; role?: Role; lectureP?: LectureLivraison; avecFuturlog?: boolean }) {
  const [lecture, futurlog] = await Promise.all([
    lectureP ?? lireLivraisonShopify(process.env, numero),
    avecFuturlog ? etatsFuturlogDe(base().db, [numero]).then((r) => ({ lue: true, ligne: r.lignes.find((x) => x.commande === numero) }), () => ({ lue: false, ligne: undefined })) : Promise.resolve(null),
  ]);
  if (lecture.etat !== 'ok') return <SourceIndisponible source="Shopify" lecture={lecture} role={role} />;
  if (lecture.valeur === null) return <p className="secondaire marge-nulle">{LIVRAISON.commandeInconnue}</p>;
  return <LivraisonVue l={lecture.valeur} role={role} maintenant={new Date()} futurlog={futurlog} />;
}
