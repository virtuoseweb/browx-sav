// Ventes attribuées à une campagne marketing (lot M3, Simon, 2026-11-26 ; docs/application.md §3 ter) : règle pure, commune à tout e-commerce, sans lecture.
// Une commande est attribuée à une campagne quand la cliente destinataire passe commande après l'envoi, dans la fenêtre réglée (`marketing_attribution_jours`).
// Défauts posés par délégation, À CONFIRMER PAR BROW.X :
//  - fenêtre : la commande est créée strictement après l'envoi et au plus N × 24 heures après (N = 7 par défaut, 1 à 30) ;
//  - chevauchement : la DERNIÈRE campagne reçue avant la commande gagne (envoi le plus récent ; à égalité, la campagne la plus récente) ;
//  - commande annulée, ou intégralement remboursée (remboursé ≥ total, total positif) : jamais attribuée ;
//  - montant : total de la commande (TTC, port compris, totalPriceSet) moins ce qui a été remboursé (totalRefundedSet) ;
//  - deux modes séparés, jamais mêlés : `reel` (destinataire `envoye` : l'e-mail est parti) et `ombre` (destinataire `simule` : rien n'est parti, ventes qui
//    AURAIENT été attribuées). Une simulation ne prend jamais une commande à une campagne réelle, et inversement.
// Une commande sans compte client (achat invité) n'est jamais attribuée : le seul lien est l'identifiant Shopify de la cliente. Montant illisible ou d'une
// autre devise que la première vue pour cette campagne : la commande compte, son montant non (`sansMontant`).
import { enCentimes } from './montant.ts';

export const MODES_ATTRIBUTION = ['reel', 'ombre'] as const;
export type ModeAttribution = (typeof MODES_ATTRIBUTION)[number];
const JOUR_MS = 86_400_000;

export interface EnvoiAttribuable { campagneId: number; client: string; le: Date; mode: ModeAttribution } // client : identifiant numérique Shopify
export interface CommandeAttribuable {
  client: string | null; // identifiant numérique Shopify ; null : sans compte
  creeeLe: Date;
  annulee: boolean;
  total: { montant: string; devise: string } | null;
  rembourse: string | null; // décimal ; null : rien de lu (compté 0)
}
export interface Attribution { campagneId: number; mode: ModeAttribution; commandes: number; centimes: number; sansMontant: number; devise: string | null }

// Identifiant numérique d'un gid client (gid://shopify/Customer/123 → « 123 ») ; autre forme : null.
export function clientDuGid(gid: string | null): string | null {
  const m = gid === null ? null : /^gid:\/\/shopify\/Customer\/([1-9]\d{0,19})$/.exec(gid);
  return m === null ? null : m[1]!;
}

// Montant attribuable en centimes : null si illisible ; 'exclue' si annulée ou intégralement remboursée.
export function montantAttribuable(c: CommandeAttribuable): number | null | 'exclue' {
  if (c.annulee) return 'exclue';
  const total = c.total === null ? null : enCentimes(c.total.montant);
  const rembourse = c.rembourse === null ? 0 : enCentimes(c.rembourse);
  if (total !== null && rembourse !== null && total > 0 && rembourse >= total) return 'exclue';
  if (total === null || total < 0 || rembourse === null || rembourse < 0) return null;
  return total - rembourse;
}

// Campagne gagnante d'une commande dans un mode : envoi le plus récent dans ]envoi, envoi + N jours] ; null : aucune.
export function campagneGagnante(c: CommandeAttribuable, envois: readonly EnvoiAttribuable[], mode: ModeAttribution, fenetreJours: number): number | null {
  if (c.client === null) return null;
  const t = c.creeeLe.getTime();
  let gagnant: EnvoiAttribuable | null = null;
  for (const e of envois) {
    if (e.mode !== mode || e.client !== c.client) continue;
    const le = e.le.getTime();
    if (!(t > le && t <= le + fenetreJours * JOUR_MS)) continue;
    if (gagnant === null || le > gagnant.le.getTime() || (le === gagnant.le.getTime() && e.campagneId > gagnant.campagneId)) gagnant = e;
  }
  return gagnant?.campagneId ?? null;
}

// Commandes (d'un jour, par exemple) attribuées par campagne et par mode ; seules les campagnes qui en reçoivent au moins une sont rendues.
export function attribuer(commandes: readonly CommandeAttribuable[], envois: readonly EnvoiAttribuable[], fenetreJours: number): Attribution[] {
  if (!Number.isInteger(fenetreJours) || fenetreJours < 1) throw new Error('fenêtre d\'attribution invalide');
  const r = new Map<string, Attribution>();
  for (const c of commandes) {
    const montant = montantAttribuable(c);
    if (montant === 'exclue') continue;
    for (const mode of MODES_ATTRIBUTION) {
      const campagneId = campagneGagnante(c, envois, mode, fenetreJours);
      if (campagneId === null) continue;
      const cle = `${campagneId}:${mode}`;
      const a = r.get(cle) ?? { campagneId, mode, commandes: 0, centimes: 0, sansMontant: 0, devise: null };
      a.commandes++;
      const devise = c.total?.devise ?? null;
      if (montant === null || devise === null || (a.devise !== null && a.devise !== devise)) a.sansMontant++;
      else {
        a.devise = devise;
        a.centimes += montant;
      }
      r.set(cle, a);
    }
  }
  return [...r.values()].sort((a, b) => a.campagneId - b.campagneId || a.mode.localeCompare(b.mode));
}

// Taux d'une campagne : commandes attribuées / destinataires envoyés (ou simulés en ombre) ; null sans destinataire.
export const tauxAttribution = (commandes: number, destinataires: number): number | null => (destinataires <= 0 ? null : commandes / destinataires);
