// Réclamations Futurlog ouvertes d'une demande (F1 à F3 et F7 `cree`), sur la page de la demande, pour tout rôle (revue de l'intégration, 2026-11-21 :
// l'équipe, destinataire des consignes « Réclamation réglée », ne voyait pas le formulaire, rendu seulement dans « Détails techniques »).
// Relances de Futurlog (2026-11-30) : nombre, dernière et prochaine date, relues en base (store/relances-futurlog.ts relancesDesTickets).
// Le compte des réponses de Futurlog à lire, et de celles prises en compte par le service, est relu en base (store/vue-client.ts mailsALire, mailsTraites) ; leur texte n'est jamais gardé : il se lit dans Gmail.
// `action` : reglerReclamationAction (commandes-relance.ts), passée par la page : ce composant n'importe aucune action serveur.
import { CODES_REGLABLES } from '../../core/suivi-reclamation.ts';
import type { ElementChronologie } from '../../store/vue-client.ts';
import { jour } from '../lib/demandes.ts';
import { DEMANDE } from '../lib/vocabulaire-equipe.ts';

export function ReclamationsAReglerEquipe({ dossierId, chronologie, action, maintenant = new Date() }: {
  dossierId: number; chronologie: ElementChronologie[]; action: (f: FormData) => Promise<void>; maintenant?: Date;
}) {
  // F7-REGLABLE-GESTE-OUVERT : un F7 dont le changement d'adresse est en cours se règle avec son geste, jamais par ce bouton (vague 6 : de même un F6 pendant l'annulation).
  const ouvertes = chronologie.flatMap((e) => (e.genre === 'ticket' && e.statut === 'cree' && e.gesteEnCours !== true && (CODES_REGLABLES as readonly string[]).includes(e.codeAction) ? [e] : []));
  if (ouvertes.length === 0) return null;
  return (
    <section className="dm-bref" aria-labelledby="titre-reclamations" data-reclamations-ouvertes>
      {ouvertes.map((e, i) => (
        <div key={e.id} className="dm-reclamation">
          <h2 id={i === 0 ? 'titre-reclamations' : undefined} className="dm-etiquette">{DEMANDE.reclamationTitre(e.ticketFuturlog)}</h2>
          <p className="marge-nulle" data-mails-futurlog={e.id}>{(e.mailsALire ?? 0) > 0 ? DEMANDE.reponsesFuturlogALire(e.mailsALire!) : (e.mailsTraites ?? 0) > 0 ? DEMANDE.reponsesFuturlogTraitees(e.mailsTraites!) : DEMANDE.reclamationSansReponse}</p>
          {e.relances !== undefined && (
            <p className="marge-nulle" data-relances-futurlog={e.id}>{DEMANDE.relancesFuturlog({
              reelles: e.relances.reelles, simulees: e.relances.simulees, arret: e.relances.arret,
              derniere: e.relances.derniereLe === null ? null : jour(e.relances.derniereLe, maintenant),
              prochaine: e.relances.prochaineLe === null ? null : jour(e.relances.prochaineLe, maintenant),
            })}</p>
          )}
          <form action={action} className="form-ligne formulaire" data-reclamation-reglee={e.id}>
            <input type="hidden" name="dossier" value={dossierId} />
            <input type="hidden" name="id" value={e.id} />
            <label className="dm-case">
              <input type="checkbox" name="verifie" value="oui" required />
              <span>{DEMANDE.caseReclamationReglee}</span>
            </label>
            <button type="submit" className="bouton bouton-secondaire">{DEMANDE.boutonReclamationReglee}</button>
          </form>
        </div>
      ))}
    </section>
  );
}
