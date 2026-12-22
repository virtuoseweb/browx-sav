// « Notes » d'une demande (NOTES-EQUIPE-1221, réunion du 21/12) : la note de la commande dans Shopify (« Renvoi de la 19122 »), ses renvois, et les notes
// internes de l'équipe. Lues par l'équipe seule : jamais envoyées à la cliente, jamais données à l'IA. Les n° de commande cités deviennent des liens.
import { Suspense } from 'react';
import type { ReactNode } from 'react';
import Link from 'next/link';
import 'server-only';
import { BoutonAction } from '../../../../components/conversation-client.tsx';
import { base } from '../../../../lib/base.ts';
import { quand } from '../../../../lib/demandes.ts';
import { lireNotesCommande } from '../../../../lib/lecture-directe.ts';
import { NOTES } from '../../../../lib/vocabulaire-equipe.ts';
import { NOTE_MAX, notesDuDossier } from '../../../../../store/notes-dossiers.ts';
import { enregistrerNote, supprimerNote } from './commandes-notes.ts';
import { dateComplete } from './tete-message.tsx';

const COMMANDES_LUES = 3;
const lien = (numero: string): ReactNode => <Link key={numero} href={`/commandes/${encodeURIComponent(numero)}`} data-lien-commande-note={numero}>{numero}</Link>;
// N° de commande Brow.X (cinq chiffres, avec ou sans « # ») écrits dans une note.
function avecLiens(note: string): ReactNode[] {
  return note.split(/(#?(?<![0-9])[0-9]{5}(?![0-9]))/).map((p, i) => (i % 2 === 1 ? <span key={i}>{lien(p.startsWith('#') ? p : `#${p}`)}</span> : p));
}

async function NoteShopify({ numero }: { numero: string }) {
  const l = await lireNotesCommande(process.env, numero).catch(() => null);
  if (l?.etat !== 'ok' || l.valeur === null) return null;
  const { note, renvois } = l.valeur;
  return (
    <>
      {note !== null && (
        <div className="dm-note" data-note-shopify={numero}>
          <span className="caption secondaire">{NOTES.shopify(numero)}</span>
          <p className="marge-nulle dm-note-texte">{avecLiens(note)}</p>
        </div>
      )}
      {renvois.length > 0 && <p className="marge-nulle dm-note" data-renvois={numero}>{NOTES.renvoi} {renvois.map((r, i) => <span key={r}>{i > 0 && ', '}{lien(r)}</span>)}</p>}
    </>
  );
}

export async function NotesDemande({ dossierId, commandes, maintenant }: { dossierId: number; commandes: readonly string[]; maintenant: Date }) {
  const notes = await notesDuDossier(base().db, dossierId).catch(() => null);
  return (
    <section className="dm-panneau dm-notes" id="notes" aria-labelledby="titre-notes" data-notes>
      <h2 id="titre-notes" className="dm-etiquette">{NOTES.titre}</h2>
      {commandes.slice(0, COMMANDES_LUES).map((n) => <Suspense key={n} fallback={null}><NoteShopify numero={n} /></Suspense>)}
      {notes === null && <p className="message-etat etat-attention marge-nulle" role="status">{NOTES.illisibles}</p>}
      {notes?.map((n) => (
        <div key={n.id} className="dm-note" data-note={n.id}>
          <p className="marge-nulle dm-note-texte">{avecLiens(n.note)}</p>
          <form action={supprimerNote} className="dm-note-pied">
            <input type="hidden" name="dossier" value={dossierId} />
            <input type="hidden" name="id" value={n.id} />
            <span className="caption secondaire" title={dateComplete(n.creeLe)}>{n.creePar.split('@')[0]}, {quand(n.creeLe, maintenant)}</span>
            <BoutonAction className="lien-bouton caption" attributs={{ 'data-retirer-note': String(n.id) }}>{NOTES.retirer}</BoutonAction>
          </form>
        </div>
      ))}
      {notes !== null && (
        <details className="dm-note-ajout">
          <summary>{NOTES.ajouter}</summary>
          <form action={enregistrerNote} className="formulaire">
            <input type="hidden" name="dossier" value={dossierId} />
            <label className="champ-etiquete">
              <span className="caption secondaire">{NOTES.interne}</span>
              <textarea name="note" className="champ" rows={3} maxLength={NOTE_MAX} required aria-label={NOTES.champ} />
            </label>
            <BoutonAction className="bouton bouton-secondaire">{NOTES.enregistrer}</BoutonAction>
          </form>
        </details>
      )}
    </section>
  );
}
