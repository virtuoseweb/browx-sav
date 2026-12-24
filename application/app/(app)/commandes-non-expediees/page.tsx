// « Commandes non expédiées » (COMMANDES-NON-EXPEDIEES-1219) : les commandes payées que Futurlog n'a pas expédiées dans le délai (2 jours ouvrés par défaut),
// relevées par le service à chaque tournée (jobs/commandes-non-expediees.ts) et gardées en base ; l'application n'appelle ni Shopify ni Futurlog. Lecture ici ;
// l'écriture est l'action « Envoyer à Futurlog » (envoi-ticket.ts), au clic d'une personne. En tête, « À corriger chez Futurlog » (ALERTES-FUTURLOG-1224) : les commandes
// que Futurlog bloque, absentes de l'autre liste ; relevées à chaque tournée, sans dépendre de l'interrupteur du relevé des non expédiées.
import { EnTete, EtatVide, dateParis } from '../../../lib/affichage.tsx';
import { base } from '../../../lib/base.ts';
import { NON_EXPEDIEES } from '../../../lib/vocabulaire-non-expediees.ts';
import { ACorrigerChezFuturlog } from '../../../components/alertes-futurlog.tsx';
import { ListeNonExpediees } from '../../../components/commandes-non-expediees.tsx';
import { lireAlertes } from '../../../../store/alertes-futurlog.ts';
import { reglagesEnvoiManuel } from '../../../../store/db.ts';
import { nonExpedieesActives, nonExpedieesAffichees, nonExpedieesJours } from '../../../../store/commandes-non-expediees.ts';
import { envoyerTicketCommande } from './envoi-ticket.ts';

export const dynamic = 'force-dynamic';
export const metadata = { title: NON_EXPEDIEES.ongletNavigateur };

export default async function PageNonExpediees({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { ticket } = await searchParams;
  const note = typeof ticket === 'string' ? NON_EXPEDIEES.notes[ticket] ?? null : null;
  const { db } = base();
  const [jours, active, liste, envois, alertes] = await Promise.all([
    nonExpedieesJours(db).catch(() => 2),
    nonExpedieesActives(db).catch(() => null),
    nonExpedieesAffichees(db).catch(() => null),
    reglagesEnvoiManuel(db).catch(() => null),
    lireAlertes(db).catch(() => null),
  ]);
  const entete = <EnTete titre={NON_EXPEDIEES.titre} phrase={NON_EXPEDIEES.intro(jours)} />;
  const corriger = <ACorrigerChezFuturlog lues={alertes} maintenant={new Date()} />;
  if (liste === null) return <>{entete}{corriger}<EtatVide>{NON_EXPEDIEES.indisponible}</EtatVide></>;
  const ouvert = envois !== null && !envois.arret && envois.actif;
  const coupure = envois === null ? NON_EXPEDIEES.coupureEnvois.illisibles : envois.arret ? NON_EXPEDIEES.coupureEnvois.pause : !envois.actif ? NON_EXPEDIEES.coupureEnvois.coupes : null;
  return (
    <>
      {entete}
      {note !== null && <p className={`message-etat ${ticket === 'planifie' || ticket === 'attente' ? 'etat-envoi' : 'etat-attention'}`} role="status" data-note-non-expediees={String(ticket)}>{note}</p>}
      {corriger}
      <h2 className="display-sm">{NON_EXPEDIEES.sousTitre}</h2>
      <p className="secondaire marge-nulle" data-derniere-lecture={liste.luLe === null ? 'jamais' : liste.luLe.toISOString()}>
        {liste.luLe === null ? NON_EXPEDIEES.jamais : NON_EXPEDIEES.le(dateParis(liste.luLe))}
      </p>
      {active === false && <EtatVide variante="ligne">{NON_EXPEDIEES.coupee}</EtatVide>}
      {liste.lignes.length === 0 ? <EtatVide>{NON_EXPEDIEES.vide}</EtatVide> : (
        <section className="section" id="non-expediees" aria-label={NON_EXPEDIEES.titre}>
          <p className="caption secondaire marge-nulle" data-affiches={liste.lignes.length}>{NON_EXPEDIEES.nombre(liste.lignes.length)}</p>
          <ListeNonExpediees lignes={liste.lignes} ouvert={ouvert} action={envoyerTicketCommande} />
          {coupure !== null && <p className="secondaire marge-nulle" data-non-expediees-coupe>{coupure}</p>}
        </section>
      )}
    </>
  );
}
