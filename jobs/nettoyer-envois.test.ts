// Nettoyage : attribution des envois entre plusieurs lignes d'un même fil (revue rv9). Faux dépôt et faux Gmail, aucun réseau.
process.env.SAV_CLE_HACHAGE ??= 'cle-de-test-fictive-de-32-caracteres-au-moins';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
const { LIGNE_TEST, empreinteTexte } = await import('../connectors/gmail-brouillons.ts');
const { decoderMessage } = await import('../connectors/gmail.ts');
const { nettoyer, sortieNettoyage, verifier, sortieVerification, acquitter, lireAcquittement, lireSolde } = await import('./nettoyer.ts');
const BOITE = 'sav@boite.test';
const b64u = (s: string) => Buffer.from(s).toString('base64url');
const msg = (id: string, labels: string[], texte: string, date: number) =>
  decoderMessage({ id, labelIds: labels, internalDate: String(date), payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: BOITE }], body: { data: b64u(texte) } } });
const T0 = Date.UTC(2026, 10, 10, 9);
const corps = (s: string) => `${LIGNE_TEST}\nRéponse prévue pour la cliente de ce fil (modèle T1, t1.fr.md) :\n\n${s}`;
function depot(lignes: any[]) {
  const statut = new Map<number, { s: string; d: string | null }>();
  return {
    statut,
    aSupprimer: async () => lignes.filter((l) => !statut.has(l.id)),
    empreintes: async () => lignes.map((l) => ({ id: l.id, empreinte: l.empreinte })),
    marquer: async (id: number, s: string, d: string | null) => { statut.set(id, { s, d }); },
    sansResultat: async () => 0,
    envoyesNonAcquittes: async () => [...statut].filter(([, v]) => v.s === 'envoye' && v.d !== 'acquitte').map(([id]) => id).sort(),
    acquitter: async (id: number) => { const v = statut.get(id); if (!v || v.s !== 'envoye') return false; v.d = 'acquitte'; return true; },
    solder: async () => false,
  };
}
const gmail = (fils: Record<string, any>, recherche: string[]) => ({
  boite: BOITE, profil: async () => BOITE, supprimer: async () => 'absent' as const, existe: async () => false,
  lireFil: async (id: string) => fils[id] ?? { id, messages: [] }, chercherEnvoyes: async () => recherche,
});

describe('nettoyer : plusieurs lignes dans un même fil', () => {
  it('X5 miroir de N2 : deux lignes, même fil, seule la ligne 2 envoyée retouchée : la ligne 2 doit être envoye', async () => {
    const d = depot([
      { id: 1, brouillonGmailId: 'd1', filId: 'f1', filGmailCree: 'f1', empreinte: empreinteTexte(corps('Bonjour A')), creeLe: new Date(T0) },
      { id: 2, brouillonGmailId: 'd2', filId: 'f1', filGmailCree: 'f1', empreinte: empreinteTexte(corps('Bonjour B')), creeLe: new Date(T0 + 1000) },
    ]);
    const g = gmail({ f1: { id: 'f1', messages: [msg('m2', ['SENT'], corps('Bonjour B, retouché'), T0 + 60_000)] } }, ['f1']);
    const b = await nettoyer(d as any, g as any, () => {});
    assert.equal(d.statut.get(2)!.s, 'envoye', 'ligne 2 marquée ' + JSON.stringify(d.statut.get(2)));
    assert.equal(sortieNettoyage(b), 1);
  });
});
