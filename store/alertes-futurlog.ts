// ALERTES-FUTURLOG-1224 : alertes de Futurlog et commandes en erreur, gardées dans `lectures_gardees` (table existante : aucune table neuve), sous deux clés
// pour que chacune garde la date de sa propre lecture. Aucune donnée de cliente : n° de commande, codes fermés, date de réception, identifiant du message.
import type { AlerteGardee } from '../core/alertes-futurlog.ts';
import type { Db } from './db.ts';
import { garderLecture, lireLectureGardee } from './lectures-gardees.ts';

export const CLE_ALERTES = 'futurlog:alertes:mails';
export const CLE_ERREURS = 'futurlog:erreurs:liste';

export interface MemoireAlertes { alertes: AlerteGardee[]; ignores: string[] } // ignores : messages ouverts et non reconnus, jamais rouverts

export async function lireMemoireAlertes(db: Pick<Db, 'select'>): Promise<MemoireAlertes> {
  const v = (await lireLectureGardee<Partial<MemoireAlertes> | null>(db, CLE_ALERTES))?.valeur;
  return { alertes: Array.isArray(v?.alertes) ? v.alertes : [], ignores: Array.isArray(v?.ignores) ? v.ignores : [] };
}
export const garderMemoireAlertes = (db: Pick<Db, 'insert'>, m: MemoireAlertes, maintenant: Date): Promise<boolean> => garderLecture(db, CLE_ALERTES, m, maintenant);
export const garderErreurs = (db: Pick<Db, 'insert'>, numeros: readonly string[], maintenant: Date): Promise<boolean> => garderLecture(db, CLE_ERREURS, numeros, maintenant);

export interface AlertesLues { alertes: AlerteGardee[]; enErreur: string[]; erreursLuesLe: Date | null } // null : jamais relevé
export async function lireAlertes(db: Pick<Db, 'select'>): Promise<AlertesLues> {
  const [memoire, erreurs] = await Promise.all([lireMemoireAlertes(db), lireLectureGardee<string[]>(db, CLE_ERREURS)]);
  const lisible = erreurs !== null && Array.isArray(erreurs.valeur);
  return { alertes: memoire.alertes, enErreur: lisible ? erreurs.valeur : [], erreursLuesLe: lisible ? erreurs.luLe : null };
}
