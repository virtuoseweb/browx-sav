// Rapport de TVA d'un mois en Excel (?mois=AAAA-MM), un clic depuis « Par mois ». Lu en base seulement ; aucun identifiant de cliente dans le fichier ; le pays
// n'est pas relevé (dit en tête du Résumé). Accès comme l'export des ventes : session et rôle d'équipe vérifiés ici.
import 'server-only';
import { base } from '../../../../../lib/base.ts';
import { chargerMois, joursAvecDetail, lireCommandesTva } from '../../../../../lib/chiffres-mois-donnees.ts';
import { feuillesRapportTva, joursDuMoisLu } from '../../../../../lib/chiffres-mois.ts';
import { roleCourant } from '../../../../../lib/role.ts';
import { TYPE_XLSX, classeurXlsx } from '../../../../../lib/xlsx.ts';

export const dynamic = 'force-dynamic';

const MOIS = /^\d{4}-(0[1-9]|1[0-2])$/;
const texte = (status: number, corps: string): Response => new Response(corps, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } });

export async function GET(requete: Request): Promise<Response> {
  const role = await roleCourant();
  if (role === null) return new Response(null, { status: 401 });
  const mois = new URL(requete.url).searchParams.get('mois') ?? '';
  if (!MOIS.test(mois)) return texte(400, 'mois illisible (AAAA-MM)');
  try {
    const db = base().db;
    const b = await chargerMois(db, new Date());
    if (b.etat === 'vide') return texte(404, 'aucun chiffre enregistré');
    const ligne = b.lignes.find((l) => l.mois === mois);
    if (ligne === undefined || ligne.etat === 'absent') return texte(404, 'mois non lu');
    const commandes = await lireCommandesTva(db, mois, b.dernierJour);
    const feuilles = feuillesRapportTva({ mois, ligne, commandes, joursDuMois: joursDuMoisLu(mois, b.dernierJour), joursAvecDetail: joursAvecDetail(b.jours, mois) });
    return new Response(Buffer.from(classeurXlsx(feuilles)), {
      headers: { 'content-type': TYPE_XLSX, 'content-disposition': `attachment; filename="rapport-tva-${mois}.xlsx"`, 'cache-control': 'no-store' },
    });
  } catch (e) {
    console.error(`[mes-chiffres] rapport tva : ${e instanceof Error ? e.name : 'erreur'}`);
    return texte(503, 'chiffres illisibles');
  }
}
