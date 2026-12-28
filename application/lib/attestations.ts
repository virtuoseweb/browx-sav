// Attestations vierges que l'équipe joint à une réponse (réunion du 2026-12-23 : « pourquoi je ne peux pas mettre d'attestation sur l'honneur ? ») : les PDF
// de templates/pieces-jointes, les mêmes que ceux du service (core/modeles.ts, empreinte contrôlée). Liste fermée : le formulaire ne poste qu'une clé.
import { lirePiece, pieceAttestation } from '../../core/modeles.ts';
import type { CleAttestation } from './vocabulaire-factures.ts';
import { ATTESTATIONS, GUIDES } from './vocabulaire-factures.ts';

const FICHIERS: Readonly<Record<CleAttestation, string>> = {
  non_reception: 'attestation-non-reception-generique.pdf',
  non_reception_gls: 'attestation-non-reception-gls.pdf',
  non_reception_dpd: 'attestation-non-reception-dpd.pdf',
  non_detention: 'attestation-non-detention-produits.pdf',
  non_conformite: 'attestation-non-conformite-commande.pdf',
  guide_pure_k: 'guide-pure-k.pdf', // DOCUMENTS-EQUIPE-1228
};

export const estAttestation = (v: unknown): v is CleAttestation => typeof v === 'string' && ([...ATTESTATIONS, ...GUIDES] as readonly string[]).includes(v);

export function lireAttestation(cle: CleAttestation, dossier: URL): { nom: string; contenu: Uint8Array } {
  const p = pieceAttestation(FICHIERS[cle], dossier);
  return { nom: p.nom, contenu: lirePiece(p) };
}
