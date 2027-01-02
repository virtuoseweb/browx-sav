// Une commande appartient-elle à une demande ? Même source que « commandes citées » de la page (store/vue-client.ts resumerDossier) : la commande du dossier, un
// n° retenu ou extrait par une décision hors rejeu, un envoi, un ticket. Relue côté serveur : le n° d'un formulaire n'est jamais cru (RENVOI-ARTICLES-1228).
import { sql } from 'drizzle-orm';
import type { Db } from './db.ts';

export async function commandeCiteeParLaDemande(db: Pick<Db, 'execute'>, dossierId: number, commande: string): Promise<boolean> {
  if (!/^#[0-9]{4,7}$/.test(commande)) return false;
  const [l] = (await db.execute(sql`select (
    exists (select 1 from dossiers where id = ${dossierId} and commande = ${commande})
    or exists (select 1 from decisions where dossier_id = ${dossierId} and not version_routeur like ${'%\\-rejeu'} and (numero_retenu = ${commande} or ${commande} = any(numeros_extraits)))
    or exists (select 1 from envois where dossier_id = ${dossierId} and commande = ${commande})
    or exists (select 1 from tickets where dossier_id = ${dossierId} and commande = ${commande})) as ok`)) as unknown as { ok: boolean }[];
  return l?.ok === true;
}
