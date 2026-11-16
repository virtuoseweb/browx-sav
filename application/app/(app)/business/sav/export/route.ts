// Export CSV de Mes chiffres > SAV (§K.7, point 9) : comptes et délais de la période et de sa comparaison, jamais un numéro de commande ni une donnée de
// cliente. Période finie avant la première demande enregistrée : rien n'est exporté et la raison est dite (jamais un fichier de zéros). Session et rôle d'équipe vérifiés ici.
import 'server-only';
import { base } from '../../../../../lib/base.ts';
import { chargerBase, chargerSav, csvSav, parametresDe } from '../../../../../lib/chiffres-donnees.ts';
import { nomFichierCsv, reponseCsv, versCsv } from '../../../../../lib/chiffres-csv.ts';
import { sujetAffiche } from '../../../../../lib/demandes.ts';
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
    const l = await chargerSav(db, b);
    if (l.etat !== 'ok') throw new Error('sav');
    if (l.valeur.etat === 'absent') return texte('Aucune demande enregistrée sur cette période.', 409);
    const t = csvSav(l.valeur, sujetAffiche);
    return reponseCsv(versCsv(t.entetes, t.lignes), nomFichierCsv('sav', b.periode.courante));
  } catch (e) {
    console.error(`[mes-chiffres] export SAV : ${e instanceof Error ? e.name : 'erreur'}`);
    return texte('chiffres illisibles', 503);
  }
}
