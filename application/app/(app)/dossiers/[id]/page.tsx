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
import { libelleDepart } from '../../../../lib/envoi-manuel.ts';
import { FILS_MAX, lireFils } from '../../../../lib/lecture-directe.ts';
import { reglagesEnvoiManuel } from '../../../../../store/db.ts';
import { dossier, lecteurSql } from '../../../../../store/vue-client.ts';
import type { ElementChronologie } from '../../../../../store/vue-client.ts';
import { EtatFuturlog } from '../../commandes/etat-futurlog.tsx';
import { annuler, repondre } from './commandes-envoi-manuel.ts';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  return { title: `Dossier ${(await params).id} · SAV Brow.X` };
}

// Statuts des envois, brouillons et tickets (store/schema.ts) vers les familles d'état de docs/design.md §7.
const STATUTS: Record<string, string> = {
  envoye: 'etat-envoi', cree: 'etat-envoi', prevu: 'etat-ombre', planifie: 'etat-brouillon', annule: 'etat-clos', supprime: 'etat-clos',
  ambigu: 'etat-attention', brouillon_prevu: 'etat-brouillon', variable_manquante: 'etat-attention', echec: 'etat-echec', erreur: 'etat-echec',
};
const classeStatut = (s: string): string => STATUTS[s] ?? 'etat-ombre';

const GENRES: Record<ElementChronologie['genre'], string> = { decision: 'Décision', envoi: 'Envoi', brouillon: 'Brouillon', envoi_manuel: 'Envoi manuel', ticket: 'Ticket Futurlog', alerte: 'Alerte' };

function Evenement({ e, dossierId }: { e: ElementChronologie; dossierId: number }) {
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
    case 'envoi_manuel':
      return (
        <span className="crm-liens">
          <Marqueur classe={classeStatut(e.statut)}>{e.statut}</Marqueur>
          <span className="code">{e.auteur}</span>
          {e.annulePar && <span className="code secondaire">annulé par {e.annulePar}</span>}
          {e.detail && <span className="code secondaire">{e.detail}</span>}
          {e.statut === 'planifie' && (
            <form action={annuler} className="crm-form-ligne">
              <input type="hidden" name="dossier" value={dossierId} />
              <input type="hidden" name="id" value={e.id} />
              <button type="submit" className="bouton bouton-secondaire">Annuler l&apos;envoi</button>
            </form>
          )}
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

const REFUS: Record<string, string> = {
  texte_vide: 'Message vide.', texte_trop_long: 'Message trop long (5 000 caractères au plus).',
  texte_caracteres: 'Message refusé : caractères de contrôle ou invisibles. Retaper le texte.',
  arret_actif: 'Refusé : l\'arrêt général est actif.', envoi_manuel_coupe: 'Refusé : l\'envoi manuel est coupé (Réglages).',
  configuration_absente: 'Refusé : la boîte SAV ou les accès Gmail ne sont pas configurés sur le serveur.',
  dossier_inconnu: 'Refusé : dossier inconnu.', fil_hors_dossier: 'Refusé : ce fil n\'appartient pas au dossier.',
  dossier_sans_demandeur: 'Refusé : le dossier n\'a pas de demandeur identifié.',
  deja_en_attente: 'Refusé : un message est déjà en attente sur ce fil. L\'annuler d\'abord.',
  gmail_indisponible: 'Refusé : Gmail n\'a pas pu être lu. Réessayer.',
  fil_refuse: 'Refusé : le fil a changé ou n\'est plus éligible (nouveau message, rebond, réponse automatique, destinataire). Relire le fil.',
  brouillon_non_cree: 'Le brouillon Gmail n\'a pas pu être créé : rien n\'est envoyé. Réessayer.',
  ligne_changee: 'Refusé : la demande a changé entre-temps.', ligne_inconnue: 'Refusé : demande inconnue.',
  plus_annulable: 'Trop tard : le passage a déjà pris ce message en charge.',
  reponse_automatique_en_attente: 'Refusé : une réponse automatique est planifiée ou d\'issue inconnue sur ce fil. Attendre qu\'elle soit réglée.',
};
// Départ : jamais « dans quelques minutes » quand la fenêtre d'envoi (jours d'envoi, 10 h 30 à 17 h 30) ou l'âge du message de la cliente (30 minutes)
// le repousse ; `depart` est calculé par l'action (departPrevu, core/route/calendrier.ts).
const MANUEL = (depart: string | null): Record<string, string> => {
  const quand = libelleDepart(depart);
  const au = quand === null ? 'dès que la fenêtre d\'envoi le permet' : `au plus tôt ${quand} (heure de Paris), selon la fenêtre d'envoi`;
  return {
    planifie: `Message enregistré. Un passage est lancé : il l'enverra ${au}, après relecture du fil.`,
    attente_planifie: `Message enregistré. Il partira ${au}, au prochain passage (le lancement immédiat n'a pas abouti).`,
    annule: 'Envoi annulé.',
  };
};

// Formulaire « Répondre » : le texte ne va jamais en base (brouillon Gmail marqué) ; le message part au prochain passage, jamais d'ici.
function Repondre({ dossierId, fils, actif, illisible }: { dossierId: number; fils: string[]; actif: boolean; illisible: boolean }) {
  if (fils.length === 0) return null;
  return (
    <Section titre="Répondre" id="titre-repondre" action={<span className="code secondaire">envoyé par le prochain passage</span>}>
      {!actif && <p className="secondaire crm-sans-marge">{illisible ? 'Réglage illisible : voir Réglages.' : 'Envoi manuel coupé ou arrêt général actif : voir Réglages.'}</p>}
      <form action={repondre} className="crm-repondre carte" data-envoi-manuel={actif ? 'actif' : 'coupe'}>
        <input type="hidden" name="dossier" value={dossierId} />
        {fils.length === 1 ? <input type="hidden" name="fil" value={fils[0]} /> : (
          <label className="crm-champ"><span className="caption-mono secondaire">Fil</span>
            <select name="fil" className="champ" required>{fils.map((f) => <option key={f} value={f}>{f}</option>)}</select>
          </label>
        )}
        <label className="crm-champ"><span className="caption-mono secondaire">Message à la cliente</span>
          <textarea name="texte" className="champ crm-zone" rows={6} maxLength={5000} required disabled={!actif} />
        </label>
        <p className="secondaire crm-sans-marge">Le texte est gardé dans un brouillon Gmail de la boîte SAV, pas dans la base. Relu avant l&apos;envoi : si la cliente ou l&apos;équipe a écrit entre-temps, il est annulé.</p>
        <button type="submit" className="bouton bouton-principal" disabled={!actif}>Planifier l&apos;envoi</button>
      </form>
    </Section>
  );
}

export default async function Dossier({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const brut = (await params).id;
  if (!/^\d{1,9}$/.test(brut)) notFound();
  // Réglage illisible (écriture hors de l'application) : l'envoi manuel est fermé et le dossier reste lisible ; jamais une erreur 500 sur tous les dossiers.
  const lireReglages = reglagesEnvoiManuel(base().db).then((r) => ({ ...r, illisible: false }), () => ({ arret: false, actif: false, illisible: true }));
  const [vue, reglages, q] = await Promise.all([dossier(lecteurSql(base().db), Number(brut)), lireReglages, searchParams]);
  if (vue === null) notFound();
  const refus = typeof q.refus === 'string' ? q.refus : null;
  const manuel = typeof q.manuel === 'string' ? q.manuel : null;
  const messagesManuel = MANUEL(typeof q.depart === 'string' ? q.depart : null);
  const manuelTexte = manuel !== null && Object.hasOwn(messagesManuel, manuel) ? messagesManuel[manuel]! : null;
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

      {refus !== null && <p className="crm-message-etat etat-echec" role="alert">{Object.hasOwn(REFUS, refus) ? REFUS[refus] : 'Refusé.'}</p>}
      {manuelTexte !== null && <p className="crm-message-etat etat-envoi" role="status">{manuelTexte}</p>}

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
                <Evenement e={e} dossierId={d.id} />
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

      <Repondre dossierId={d.id} fils={fils.slice(0, FILS_MAX)} actif={reglages.actif && !reglages.arret} illisible={reglages.illisible} />
    </>
  );
}
