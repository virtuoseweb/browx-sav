// LANGUE-CLIENTE-1230 : branchement réel de la traduction d'une réponse automatique (core/langue-envoi.ts) : réglage relu, appel d'IA compté, texte français gardé.
// Le français de ce qui est parti est gardé AVANT l'envoi (table `traductions`, 30 jours, comme les messages) : le service relit ses propres e-mails dans Gmail pour ne pas répéter
// une attente, retrouver une promesse ou reconnaître un choix qu'il a proposé, avec des règles écrites pour le français. Sans lui, il ne se comprendrait plus.
import type { FilGmail } from '../connectors/gmail.ts';
import type { ClientEnquete } from '../core/enquete.ts';
import { MOTS_IMPOSES, apresTraduction, avantTraduction, cleEnvoiTraduit, controlerEnvoiTraduit } from '../core/langue-envoi.ts';
import { MODELE_TRADUCTION, traduire } from '../core/traduction.ts';
import type { Db } from '../store/db.ts';
import { enregistrerAppel, lireCouts } from '../store/appels-ia.ts';
import { envoisDansLaLangue, garderTraduction, lireTraductions } from '../store/traductions.ts';

const DELAI_MS = 20_000;

export interface TraductionEnvoi {
  ouverte(): Promise<boolean>;
  traduire(corps: string, vers: string): Promise<{ texte: string } | { refus: string }>;
  garder(messageId: string, langue: string, francais: string): Promise<boolean>;
}

export function traductionEnvoiReelle(db: Db, client: ClientEnquete | null, passageId: number): TraductionEnvoi {
  return {
    ouverte: () => envoisDansLaLangue(db),
    async traduire(corps, vers) {
      if (client === null) return { refus: 'sans_client' };
      if ((await lireCouts(db, new Date())).etat === 'atteint') return { refus: 'budget' };
      const { source, prenom } = avantTraduction(corps);
      const r = await traduire(client, source, vers, DELAI_MS, MOTS_IMPOSES[vers]);
      await enregistrerAppel(db, { usage: 'traduction', modele: MODELE_TRADUCTION, jetons: r.usage, passageId }).catch(() => false);
      if (r.issue !== 'ok') return { refus: r.issue };
      const [regle] = controlerEnvoiTraduit(source, r.texte, vers);
      return regle === undefined ? { texte: apresTraduction(r.texte, prenom) } : { refus: regle };
    },
    garder: (messageId, langue, francais) => garderTraduction(db, cleEnvoiTraduit(messageId), { langueSource: langue, vers: 'fr', texte: francais }),
  };
}

// Conversation telle que le passage la lit : nos réponses traduites y reprennent leur texte français. Les messages de la cliente et de l'équipe ne changent pas.
export async function nosReponsesEnFrancais(db: Pick<Db, 'select'>, fil: FilGmail): Promise<FilGmail> {
  const cles = new Map(fil.messages.flatMap((m) => {
    const id = m.labelIds.includes('SENT') ? m.entetes['message-id'] : undefined;
    return id === undefined ? [] : [[m.id, cleEnvoiTraduit(id)] as const];
  }));
  if (cles.size === 0) return fil;
  const gardees = await lireTraductions(db, [...cles.values()]);
  if (gardees.size === 0) return fil;
  return { ...fil, messages: fil.messages.map((m) => { const t = gardees.get(cles.get(m.id) ?? ''); return t === undefined ? m : { ...m, texte: t.texte }; }) };
}
