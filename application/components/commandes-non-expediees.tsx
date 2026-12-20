// Liste « Commandes non expédiées » (COMMANDES-NON-EXPEDIEES-1219) : composant serveur, aucune lecture ici. Par commande, « Préparer le ticket Futurlog » ouvre un
// formulaire au texte prérempli (core/commandes-non-expediees.ts brouillonTicketNonExpediee) que la personne relit et modifie ; « Envoyer à Futurlog » est le seul
// geste qui écrit (l'action serveur enregistre le ticket, le passage des envois de l'équipe le transmet : store/tickets-commandes.ts).
import { dateParis } from '../lib/affichage.tsx';
import { brouillonTicketNonExpediee } from '../../core/commandes-non-expediees.ts';
import type { LigneNonExpediee } from '../../core/commandes-non-expediees.ts';
import { NON_EXPEDIEES } from '../lib/vocabulaire-non-expediees.ts';
import { BoutonAction } from './conversation-client.tsx';

type ActionEnvoi = (f: FormData) => void | Promise<void>;

export function ListeNonExpediees({ lignes, ouvert, action }: { lignes: readonly LigneNonExpediee[]; ouvert: boolean; action: ActionEnvoi }) {
  return (
    <ul className="liste-non-expediees" data-non-expediees={lignes.length}>
      {lignes.map((l) => {
        const b = brouillonTicketNonExpediee(l.commande, new Date(l.creeeLe));
        return (
          <li key={l.commande} className="section" data-commande-non-expediee={l.commande}>
            <p className="marge-nulle">
              <strong>{l.commande}</strong>
              <span className="secondaire"> · {NON_EXPEDIEES.colonnes.passee} {dateParis(new Date(l.creeeLe))} · {NON_EXPEDIEES.retard(l.joursOuvres)}</span>
            </p>
            <details data-preparer-ticket={l.commande}>
              <summary className="bouton bouton-secondaire">{NON_EXPEDIEES.preparer}</summary>
              <form action={action} className="formulaire" data-ticket-non-expediee={l.commande}>
                <input type="hidden" name="commande" value={l.commande} />
                <label className="champ-etiquete">
                  <span>{NON_EXPEDIEES.titreChamp}</span>
                  <input name="sujet" className="champ" maxLength={200} required defaultValue={b.sujet} />
                </label>
                <label className="champ-etiquete">
                  <span>{NON_EXPEDIEES.messageChamp}</span>
                  <textarea name="texte" className="champ" rows={6} maxLength={5000} required defaultValue={b.texte} />
                </label>
                <BoutonAction className="bouton bouton-principal" disabled={!ouvert} attributs={{ 'data-envoyer-non-expediee': l.commande }}>{NON_EXPEDIEES.envoyer}</BoutonAction>
              </form>
            </details>
          </li>
        );
      })}
    </ul>
  );
}
