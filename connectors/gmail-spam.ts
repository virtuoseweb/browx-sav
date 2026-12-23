// Spam (SPAM-REMONTE-1223, demande de Brow.X) : sortir UN message reconnu d'une cliente du dossier Spam. users.messages.modify avec
// removeLabelIds ['SPAM'] et addLabelIds ['INBOX'], rien d'autre : le message seul, jamais le fil (les autres spams du fil y restent), jamais lu,
// envoyé ni supprimé. Portée : gmail.modify (déjà accordée à la boîte SAV, docs/architecture.md ; aucune portée élargie). Idempotent : Gmail rend le
// message inchangé s'il n'est plus en Spam. Sans fetch global imposé : injectable pour les tests.
import { ErreurGmail, ID_GMAIL, codeErreur } from './gmail.ts';

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';

export async function sortirDuSpam(token: string, messageId: string, f: typeof fetch = fetch): Promise<void> {
  if (!ID_GMAIL.test(messageId)) throw new ErreurGmail(400, 'identifiant de message invalide', 'invalide');
  const res = await f(`${API}/messages/${encodeURIComponent(messageId)}/modify`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ removeLabelIds: ['SPAM'], addLabelIds: ['INBOX'] }),
  });
  if (!res.ok) {
    const code = codeErreur(await res.json().catch(() => null));
    throw new ErreurGmail(res.status, `Gmail HTTP ${res.status} (${code})`, code);
  }
}
