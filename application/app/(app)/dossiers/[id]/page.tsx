// Dossier (docs/application.md §3) : la chronologie de la base s'affiche tout de suite (décisions avec intentions A et B, route, motif,
// modèle ; envois ; brouillons ; tickets ; alertes du flux), avec l'état Futurlog de ses commandes vu par le passage (base) ; les messages
// du fil sont lus en direct dans Gmail, en flux (Suspense), sans rien écrire en base (métadonnées seules). Pas de loading.tsx sur ce segment
// ni au-dessus (la liste a le sien dans le groupe (liste)) : un notFound() venu après le début du flux part avec un statut 200 ; la partie
// base est rapide, la partie lente en Suspense.
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import 'server-only';
import { EtatDossier, LiensCommandes, Marqueur, Section, SourceIndisponible, Squelette, dateParis, empreinteCourte, hrefClient, hrefCommande } from '../../../../components/crm.tsx';
import { base } from '../../../../lib/base.ts';
import { FILS_MAX, lireFils } from '../../../../lib/lecture-directe.ts';
import { dossier, lecteurSql } from '../../../../../store/vue-client.ts';
import type { ElementChronologie } from '../../../../../store/vue-client.ts';
import { EtatFuturlog } from '../../commandes/etat-futurlog.tsx';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  return { title: `Dossier ${(await params).id} · SAV Brow.X` };
}

// Statuts des envois, brouillons et tickets (store/schema.ts) vers les familles d'état de docs/design.md §7.
const STATUTS: Record<string, string> = {
  envoye: 'etat-envoi', cree: 'etat-envoi', prevu: 'etat-ombre', planifie: 'etat-brouillon', annule: 'etat-clos', supprime: 'etat-clos',
  ambigu: 'etat-attention', variable_manquante: 'etat-attention', echec: 'etat-echec', erreur: 'etat-echec',
};
const classeStatut = (s: string): string => STATUTS[s] ?? 'etat-ombre';

const GENRES: Record<ElementChronologie['genre'], string> = { decision: 'Décision', envoi: 'Envoi', brouillon: 'Brouillon', ticket: 'Ticket Futurlog', alerte: 'Alerte' };

function Evenement({ e }: { e: ElementChronologie }) {
  switch (e.genre) {
    case 'decision': {
      const desaccord = e.intentionA !== null && e.intentionB !== null && e.intentionA !== e.intentionB;
      return (
        <>
          <dl className="crm-paires">
            <div><dt>Intention A</dt><dd className="code">{e.intentionA ?? 'aucune'}</dd></div>
            <div><dt>Intention B</dt><dd className="code">{e.intentionB ?? 'aucune'}</dd></div>
            <div><dt>Route</dt><dd className="code">{e.route}{e.routeAujourdhui !== e.route && <> (aujourd'hui {e.routeAujourdhui})</>}</dd></div>
            <div><dt>Motif</dt><dd className="code">{e.motif} · {e.regle}</dd></div>
            <div><dt>Modèle</dt><dd className="code">{e.codeMessage === null ? 'aucun' : `${e.codeMessage} · ${e.modele ?? ''}${e.langue ? ` · ${e.langue}` : ''}`}</dd></div>
          </dl>
          {(desaccord || e.urgente) && (
            <span className="crm-liens">
              {desaccord && <Marqueur classe="etat-attention">A et B en désaccord</Marqueur>}
              {e.urgente && <Marqueur classe="etat-echec">urgente</Marqueur>}
            </span>
          )}
        </>
      );
    }
    case 'envoi':
    case 'brouillon':
      return (
        <span className="crm-liens">
          <Marqueur classe={classeStatut(e.statut)}>{e.statut}</Marqueur>
          <span className="code">{e.codeMessage} · {e.modele}</span>
          {e.detail && <span className="code secondaire">{e.detail}</span>}
        </span>
      );
    case 'ticket':
      return (
        <span className="crm-liens">
          <Marqueur classe={classeStatut(e.statut)}>{e.statut}</Marqueur>
          <span className="code">{e.codeAction}</span>
          <Link href={hrefCommande(e.commande)} className="code">{e.commande}</Link>
          {e.ticketFuturlog && <span className="code">ticket {e.ticketFuturlog}</span>}
          {e.detail && <span className="code secondaire">{e.detail}</span>}
        </span>
      );
    case 'alerte':
      return (
        <span className="crm-liens">
          <Marqueur classe="etat-attention">{e.type}</Marqueur>
          <span className="code secondaire">{e.detail}</span>
        </span>
      );
  }
}

// Messages du fil, lus dans Gmail au moment de l'affichage ; texte affiché comme texte (contenu client, jamais interprété).
async function MessagesGmail({ fils }: { fils: string[] }) {
  const lecture = await lireFils(process.env, fils);
  if (lecture.etat !== 'ok') return <SourceIndisponible source="Gmail" lecture={lecture} />;
  const { manquants, nonLus } = lecture.valeur;
  const messages = lecture.valeur.fils.flatMap((f) => f.messages.map((m) => ({ ...m, fil: f.id }))).sort((a, b) => a.date - b.date);
  // Un fil illisible (supprimé dans Gmail, erreur) est signalé à l'unité ; les messages des autres fils restent affichés.
  const signalements = (manquants.length > 0 || nonLus > 0) && (
    <ul className="crm-signalements" data-source="gmail-manquants">
      {manquants.map((m) => (
        <li key={m.id} className="crm-liens">
          <Marqueur classe="etat-attention">fil illisible</Marqueur>
          <span className="code secondaire">fil {m.id}{m.code && <> · {m.code}</>}</span>
        </li>
      ))}
      {nonLus > 0 && <li className="secondaire">{nonLus} fil{nonLus > 1 ? 's' : ''} non lu{nonLus > 1 ? 's' : ''} : au plus {FILS_MAX} fils lus par dossier.</li>}
    </ul>
  );
  if (messages.length === 0) return <>{signalements}<div className="etat-vide"><p>Aucun message dans ces fils.</p></div></>;
  return (
    <>
    {signalements}
    <ol className="crm-messages" data-source="gmail">
      {messages.map((m) => (
        <li key={m.id} className="carte crm-message">
          <div className="crm-message-tete">
            <span className="crm-fort">{m.de}</span>
            <span className="code secondaire">{dateParis(m.date)}</span>
            {m.brouillon && <Marqueur classe="etat-brouillon">brouillon</Marqueur>}
            {m.piecesJointes && <Marqueur classe="etat-ombre">pièce jointe</Marqueur>}
          </div>
          <span className="secondaire">{m.objet}</span>
          <p className="crm-texte">{m.texte}</p>
        </li>
      ))}
    </ol>
    </>
  );
}

export default async function Dossier({ params }: { params: Promise<{ id: string }> }) {
  const brut = (await params).id;
  if (!/^\d{1,9}$/.test(brut)) notFound();
  const vue = await dossier(lecteurSql(base().db), Number(brut));
  if (vue === null) notFound();
  const { dossier: d, fils, chronologie } = vue;
  const maintenant = new Date();
  return (
    <>
      <header className="entete-page">
        <span className="caption-mono secondaire">Dossier</span>
        <div className="crm-titre">
          <h1 className="display-md">Dossier n° {d.id}</h1>
          <EtatDossier d={d} maintenant={maintenant} />
        </div>
      </header>

      <section className="cartes" aria-label="Synthèse du dossier">
        <div className="carte">
          <span className="caption-mono secondaire">Client</span>
          {d.client === null ? <span className="secondaire">inconnu</span> : <Link href={hrefClient(d.client)} className="code crm-fort">{empreinteCourte(d.client)}</Link>}
        </div>
        <div className="carte">
          <span className="caption-mono secondaire">Commandes citées</span>
          <LiensCommandes numeros={d.commandes} />
        </div>
        <div className="carte">
          <span className="caption-mono secondaire">Flux</span>
          <span className="code">{d.flux ?? 'aucun'}</span>
        </div>
        <div className="carte">
          <span className="caption-mono secondaire">Ouvert · dernier message</span>
          <span className="code">{dateParis(d.ouvertLe)} · {dateParis(d.majLe)}</span>
        </div>
      </section>

      <Section titre="Chronologie" id="titre-chronologie">
        {chronologie.length === 0 ? (
          <div className="etat-vide"><p>Aucun événement enregistré.</p></div>
        ) : (
          <ol className="crm-chronologie" data-source="base">
            {chronologie.map((e) => (
              <li key={`${e.genre}-${e.id}`} className="crm-evenement" data-genre={e.genre}>
                <span className="crm-noeud" aria-hidden="true" />
                <div className="crm-evenement-tete">
                  <span className="crm-fort">{GENRES[e.genre]}</span>
                  <span className="code secondaire">{dateParis(e.le)}</span>
                  {'filId' in e && <span className="code secondaire">fil {e.filId}</span>}
                </div>
                <Evenement e={e} />
              </li>
            ))}
          </ol>
        )}
      </Section>

      {d.commandes.length > 0 && (
        <Section titre="Futurlog" id="titre-futurlog" action={<span className="code secondaire">vu par le passage</span>}>
          <EtatFuturlog numeros={d.commandes} />
        </Section>
      )}

      <Section titre="Messages du fil" id="titre-messages" action={<span className="code secondaire">{fils.length > FILS_MAX ? `${FILS_MAX} fils lus sur ${fils.length}` : `${fils.length} fil${fils.length > 1 ? 's' : ''}`} · Gmail</span>}>
        {fils.length === 0
          ? <div className="etat-vide"><p>Aucun fil rattaché.</p></div>
          : <Suspense fallback={<Squelette lignes={4} libelle="Lecture des messages dans Gmail" />}><MessagesGmail fils={fils} /></Suspense>}
      </Section>
    </>
  );
}
