// LANGUE-CLIENTE-1230 : branchement réel de la traduction d'une réponse automatique (core/langue-envoi.ts) : réglage relu, appels d'IA comptés, texte français gardé.
// Le service relit ses propres e-mails dans Gmail pour ne pas répéter une attente, retrouver une promesse ou reconnaître un choix qu'il a proposé, avec des règles écrites pour le
// français : le français de ce qui part traduit est donc gardé (table `traductions`, 30 jours, comme les messages) juste avant l'envoi, et remis à la lecture.
import type { ClientEnquete } from '../core/enquete.ts';
import { cleEnvoiTraduit, traduireReponse } from '../core/langue-envoi.ts';
import type { LangueEnvoi } from '../core/langue-envoi.ts';
import { MODELE_TRADUCTION } from '../core/traduction.ts';
import type { Db } from '../store/db.ts';
import { enregistrerAppel, lireCouts } from '../store/appels-ia.ts';
import { envoisDansLaLangue, garderTraduction, oublierTraduction } from '../store/traductions.ts';

const DELAI_MS = 20_000; // par appel : la traduction, puis sa relecture

export interface TraductionEnvoi {
  ouverte(): Promise<boolean>;
  traduire(corps: string, vers: LangueEnvoi): Promise<{ texte: string } | { refus: string }>;
  // Mémoire de ce qui part, juste avant l'envoi : le français d'une réponse traduite, ou rien (`null` : elle part en français, un ancien texte gardé pour cette ligne serait faux).
  memoriser(messageId: string, langue: LangueEnvoi, francais: string | null): Promise<boolean>;
}

export function traductionEnvoiReelle(db: Db, client: ClientEnquete | null, passageId: number): TraductionEnvoi {
  return {
    ouverte: () => envoisDansLaLangue(db),
    async traduire(corps, vers) {
      if (client === null) return { refus: 'sans_client' };
      if ((await lireCouts(db, new Date())).etat === 'atteint') return { refus: 'budget' };
      return traduireReponse(client, corps, vers, DELAI_MS, (jetons) => enregistrerAppel(db, { usage: 'traduction', modele: MODELE_TRADUCTION, jetons, passageId }).catch(() => false));
    },
    memoriser: (messageId, langue, francais) => francais === null ? oublierTraduction(db, cleEnvoiTraduit(messageId))
      : garderTraduction(db, cleEnvoiTraduit(messageId), { langueSource: langue, vers: 'fr', texte: francais }),
  };
}
