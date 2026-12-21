// Marque « lu » dans Gmail (réunion du 21/12 : « l'ouverture d'un message dans l'application SAV marque automatiquement l'e-mail comme lu », « les
// e-mails traités par l'agent IA restent affichés comme non lus ») : users.threads.modify avec removeLabelIds ['UNREAD'], rien d'autre. Aucune
// autre étiquette n'est touchée, aucun message n'est lu, envoyé ni supprimé. Portée : gmail.modify (déjà accordée à la boîte SAV,
// connectors/gmail-formulaire.ts). Un fil déjà lu ne coûte rien de plus (Gmail rend le fil inchangé).
// Sans fetch global imposé : injectable pour les tests.
import { ErreurGmail, codeErreur } from './gmail.ts';

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
export const ID_FIL_GMAIL = /^[A-Za-z0-9_-]{1,100}$/;

// Un fil : POST threads/{id}/modify. Un identifiant hors forme n'est jamais envoyé (ErreurGmail 400 'invalide').
export async function marquerFilLu(token: string, filId: string, f: typeof fetch = fetch): Promise<void> {
  if (!ID_FIL_GMAIL.test(filId)) throw new ErreurGmail(400, 'identifiant de fil invalide', 'invalide');
  const res = await f(`${API}/threads/${encodeURIComponent(filId)}/modify`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ removeLabelIds: ['UNREAD'] }),
  });
  if (!res.ok) {
    const code = codeErreur(await res.json().catch(() => null));
    throw new ErreurGmail(res.status, `Gmail HTTP ${res.status} (${code})`, code);
  }
}

// Plusieurs fils, chacun à part : un fil supprimé ou refusé ne bloque pas les autres. Rend les fils marqués et les échecs (code court seulement).
export async function marquerFilsLus(token: string, filIds: readonly string[], f: typeof fetch = fetch): Promise<{ lus: string[]; echecs: { id: string; code: string | null; statut: number | null }[] }> {
  const ids = [...new Set(filIds)];
  const r = await Promise.allSettled(ids.map((id) => marquerFilLu(token, id, f)));
  const lus: string[] = [];
  const echecs: { id: string; code: string | null; statut: number | null }[] = [];
  r.forEach((x, i) => {
    if (x.status === 'fulfilled') lus.push(ids[i]!);
    else echecs.push({ id: ids[i]!, code: x.reason instanceof ErreurGmail ? x.reason.code : null, statut: x.reason instanceof ErreurGmail ? x.reason.statut : null });
  });
  return { lus, echecs };
}

// Un fil a-t-il un message non lu ? (étiquettes rendues par la lecture du fil, connectors/gmail.ts decoderMessage)
export const filNonLu = (fil: { messages: readonly { labelIds: readonly string[] }[] }): boolean => fil.messages.some((m) => m.labelIds.includes('UNREAD'));
