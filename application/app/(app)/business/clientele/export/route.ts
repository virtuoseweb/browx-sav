// Export CSV de Mes chiffres > Clientèle (§K.6) : un mois par ligne (comptes et sommes), aucune donnée de cliente. Sans le détail des commandes, ou avec un
// détail partiel, rien n'est exporté et la raison est dite (jamais un fichier de zéros). Session et rôle d'équipe vérifiés ici.
import 'server-only';
import { base } from '../../../../../lib/base.ts';
import { chargerBase, chargerClientele, clienteleLue, csvClientele, parametresDe } from '../../../../../lib/chiffres-donnees.ts';
import { nomFichierCsv, reponseCsv, versCsv } from '../../../../../lib/chiffres-csv.ts';
import { TEXTES, phraseClientelePartielle } from '../../../../../lib/chiffres-textes.ts';
import { roleCourant } from '../../../../../lib/role.ts';

export const dynamic = 'force-dynamic';
const texte = (t: string, status: number) => new Response(t, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } });

export async function GET(requete: Request): Promise<Response> {
  const role = await roleCourant();
  if (role === null) return new Response(null, { status: 401 });
  try {
    const db = base().db;
    const b = await chargerBase(db, parametresDe(new URL(requete.url).searchParams), new Date());
    if (b.etat === 'vide') return texte('aucun chiffre enregistré', 404);
    const c = clienteleLue(await chargerClientele(db, b));
    if (c.etat === 'detail_absent') return texte(TEXTES.detailAbsent, 409);
    if (c.etat === 'partielle') return texte(phraseClientelePartielle(c.depuis), 409);
    if (c.etat !== 'fiable') throw new Error('clientele');
    const t = csvClientele(c.sortie.mois);
    return reponseCsv(versCsv(t.entetes, t.lignes), nomFichierCsv('clientele', b.periode.courante));
  } catch (e) {
    console.error(`[mes-chiffres] export clientèle : ${e instanceof Error ? e.name : 'erreur'}`);
    return texte('chiffres illisibles', 503);
  }
}
