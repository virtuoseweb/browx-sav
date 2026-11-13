// Relancer le flux pour un fil depuis un dossier (lot L7a, docs/application.md §3) : contrôles côté serveur AVANT de lancer le passage `fil`. Le
// passage refait les mêmes contrôles juste avant de décider (jobs/passage.ts) ; ici, l'équipe voit le refus tout de suite, nommé. Réservé à
// l'administration : une re-décision peut faire partir un envoi (sens de sûreté, docs/application.md phase 6). L'application ne décide rien.
// Pas de `server-only` ici : le fichier est testé par node --test (lib/relance-fil.spec.ts) ; seule la Server Action l'importe.
import { sansNosBrouillons } from '../../connectors/gmail-brouillons.ts';
import type { FilGmail } from '../../connectors/gmail.ts';
import { analyserFil, nosEnvois } from '../../jobs/entree.ts';
import { FIL_GMAIL, motifRefusRelance, reponseApresDernierMessage } from '../../jobs/relance-fil.ts';
import type { MotifRefusRelance } from '../../jobs/relance-fil.ts';
import { envoisDuFil, reglagesEnvoiManuel } from '../../store/db.ts';
import type { Db } from '../../store/db.ts';
import { lireBlocagesRelance } from '../../store/relance-fil.ts';
import type { BlocagesRelance } from '../../store/relance-fil.ts';
import type { Role } from '../../store/reglages.ts';
import { dossier as vueDossier, lecteurSql } from '../../store/vue-client.ts';
import type { Lecture } from './lecture-directe.ts';

export type CodeRefusRelance =
  | 'reserve_admin' | 'confirmation_requise' | 'fil_invalide' | 'dossier_inconnu' | 'fil_hors_dossier' | 'arret_actif' | 'configuration_absente'
  | 'gmail_indisponible' | 'fil_ecarte' | MotifRefusRelance;

export interface DepotRelance {
  arret(): Promise<boolean>; // interrupteur d'arrêt : le passage ne tournerait pas ; illisible = arrêt
  fils(dossierId: number): Promise<string[] | null>; // fils du dossier ; null : dossier inconnu
  blocages(filId: string, dossierId: number): Promise<BlocagesRelance>; // lot L14 : frères du dossier de la demande ET du dossier courant du fil
  nos(filId: string): Promise<{ messageIds: string[]; gmailIds: string[] }>;
}

export interface OutilsRelance {
  boite: string;
  lireFil(filId: string): Promise<Lecture<FilGmail>>;
}

export interface DemandeRelance {
  role: Role;
  confirme: boolean;
  dossierId: number;
  filId: string;
}

export type IssueControleRelance = { ok: true } | { ok: false; code: CodeRefusRelance; detail: string | null };
const refus = (code: CodeRefusRelance, detail: string | null = null): IssueControleRelance => ({ ok: false, code, detail });

// Ordre : droits et saisie, puis la base (arrêt, dossier, blocages), puis Gmail (une réponse de notre part déjà partie après le dernier message).
export async function controlerRelance(d: DepotRelance, o: OutilsRelance | null, q: DemandeRelance): Promise<IssueControleRelance> {
  if (q.role !== 'admin') return refus('reserve_admin');
  if (!q.confirme) return refus('confirmation_requise');
  if (!FIL_GMAIL.test(q.filId)) return refus('fil_invalide');
  if (await d.arret().catch(() => true)) return refus('arret_actif');
  const fils = await d.fils(q.dossierId);
  if (fils === null) return refus('dossier_inconnu');
  if (!fils.includes(q.filId)) return refus('fil_hors_dossier');
  const b = await d.blocages(q.filId, q.dossierId);
  const enBase = motifRefusRelance(b, false);
  if (enBase !== null) return refus(enBase);
  if (o === null) return refus('configuration_absente');
  const lu = await o.lireFil(q.filId);
  if (lu.etat !== 'ok') return refus('gmail_indisponible', lu.raison);
  const fil = sansNosBrouillons(lu.valeur);
  const nos = nosEnvois(await d.nos(q.filId));
  const a = analyserFil(fil, o.boite, nos);
  if (a.type !== 'retenu') return refus('fil_ecarte', a.raison);
  const motif = motifRefusRelance(b, reponseApresDernierMessage(fil, a.fil.dernierMessage, nos));
  return motif === null ? { ok: true } : refus(motif);
}

export function depotRelanceReel(db: Db): DepotRelance {
  return {
    arret: async () => (await reglagesEnvoiManuel(db)).arret,
    async fils(id) {
      const v = await vueDossier(lecteurSql(db), id);
      return v === null ? null : v.fils;
    },
    blocages: (filId, dossierId) => lireBlocagesRelance(db, filId, dossierId),
    async nos(filId) {
      return (await envoisDuFil(db, filId)).nos;
    },
  };
}
