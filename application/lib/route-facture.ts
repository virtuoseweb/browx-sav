// « Voir la facture » (FACTURES-1219) : route GET en lecture seule (app/api/facture/route.ts). Relit la session et le rôle (401), lit la commande
// dans Shopify, fabrique le document demandé en mémoire (core/facture.ts, core/facture-pdf.ts) et le sert en PDF. Rien n'est écrit, rien n'est gardé.
// Pas de `server-only` : testé par node --test (lib/route-facture.spec.ts).
import { TYPES_DOCUMENT, construireDocument } from '../../core/facture.ts';
import type { CommandeDocument, CorrectionFacture, ModeFactures, TypeDocument } from '../../core/facture.ts';
import { dessinerDocument } from '../../core/facture-pdf.ts';
import type { Lecture } from './lecture-directe.ts';
import { nomPourEnTete } from './pieces-jointes.ts';

export interface DependancesFacture {
  session(): Promise<string>;
  autorise(adresse: string): boolean;
  lireCommande(numero: string): Promise<Lecture<CommandeDocument | null>>;
  mode?(): Promise<ModeFactures>; // réglage `factures_mode` ; absent ou illisible : simple
  maintenant?: () => Date;
}

const CHAMP_MAX = 300;
const champ = (q: URLSearchParams, nom: string): string | null => {
  const v = q.get(nom);
  return v === null || v.trim() === '' ? null : v.slice(0, CHAMP_MAX);
};

// Paramètres lus de l'URL : n° de commande strict, type de la liste fermée, correction facultative.
export function lireDemande(q: URLSearchParams): { numero: string; type: TypeDocument; rang: number | undefined; correction: CorrectionFacture; telecharger: boolean } | null {
  const brut = (q.get('commande') ?? '').trim().toUpperCase();
  const numero = brut.startsWith('#') ? brut : `#${brut}`;
  if (!/^#[A-Z0-9-]{1,20}$/.test(numero)) return null;
  const type = (q.get('type') ?? 'facture') as TypeDocument;
  if (!TYPES_DOCUMENT.includes(type)) return null;
  const r = q.get('rang');
  const rang = r !== null && /^\d{1,3}$/.test(r) && Number(r) > 0 ? Number(r) : undefined;
  return {
    numero, type, rang, telecharger: q.get('telecharger') === '1',
    correction: { nom: champ(q, 'nom'), societe: champ(q, 'societe'), adresse: champ(q, 'adresse'), tva: champ(q, 'tva'), remarque: champ(q, 'remarque') },
  };
}

const texte = (statut: number, corps: string): Response =>
  new Response(corps, { status: statut, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });

export function creerGetFacture(d: DependancesFacture): (req: Request) => Promise<Response> {
  return async (req) => {
    const adresse = await d.session();
    if (adresse === '' || !d.autorise(adresse)) return texte(401, 'Non autorisé.');
    const demande = lireDemande(new URL(req.url).searchParams);
    if (demande === null) return texte(400, 'Commande ou document inconnu.');
    const l = await d.lireCommande(demande.numero);
    if (l.etat !== 'ok') return texte(503, 'Shopify ne répond pas : réessayez dans un instant.');
    if (l.valeur === null) return texte(404, `Aucune commande ${demande.numero} dans Shopify.`);
    const mode = d.mode === undefined ? 'simple' : await d.mode().catch((): ModeFactures => 'simple');
    const doc = construireDocument(l.valeur, demande.type, { correction: demande.correction, rang: demande.rang, mode, maintenant: d.maintenant?.() });
    const octets = await dessinerDocument(doc);
    return new Response(Buffer.from(octets), {
      status: 200,
      headers: {
        'content-type': 'application/pdf',
        'content-disposition': `${demande.telecharger ? 'attachment' : 'inline'}; filename="${nomPourEnTete(doc.nomFichier)}"`,
        'cache-control': 'no-store',
      },
    });
  };
}
