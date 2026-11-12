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
import { lever, relancer } from './commandes-relance.ts';
import '../../reglages/reglages.css'; // case de confirmation et champ désactivé (rg-case, rg-fieldset), comme la page d'un modèle
import { auth, autorisee } from '../../../../auth.ts';
import { jetonDeclencheur } from '../../../../lib/declencheur.ts';
import { roleDe } from '../../../../../store/reglages.ts';
import type { Role } from '../../../../../store/reglages.ts';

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

const GENRES: Record<ElementChronologie['genre'], string> = { decision: 'Décision', envoi: 'Envoi', brouillon: 'Brouillon', envoi_manuel: 'Envoi manuel', ticket: 'Ticket Futurlog', alerte: 'Alerte', campagne: 'Campagne' };

function Evenement({ e, dossierId, role }: { e: ElementChronologie; dossierId: number; role: Role }) {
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
          {/* Lot L7a : issue incertaine, le fil est bloqué (ni réponse automatique, ni nouveau message, ni relance) jusqu'à la réconciliation ou cette levée. */}
          {e.statut === 'ambigu' && (role === 'admin' ? (
            <form action={lever} className="crm-form-ligne" data-levee={e.id}>
              <input type="hidden" name="dossier" value={dossierId} />
              <input type="hidden" name="id" value={e.id} />
              <label className="rg-case">
                <input type="checkbox" name="verifie" value="oui" required />
                <span>J&apos;ai vérifié dans Gmail que ce message n&apos;est pas parti</span>
              </label>
              <button type="submit" className="bouton bouton-secondaire">Lever le blocage</button>
            </form>
          ) : <span className="secondaire">fil bloqué : levée réservée à l&apos;administration</span>)}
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
    case 'campagne':
      // Lot L9 : le dossier fait partie d'une campagne SAV (sélection de dossiers) ; l'issue de sa cible, jamais le texte.
      return (
        <span className="crm-liens">
          <Link href={`/campagnes/${e.id}`} className="code crm-fort">campagne {e.id}</Link>
          <span className="code">{e.type === 'message' ? 'message' : 'relance du flux'}</span>
          <span className="code">{e.auteur}</span>
          <Marqueur classe={e.issue === null || e.issue === 'en_cours' ? 'etat-brouillon' : e.issue === 'planifie' || e.issue.startsWith('decide_') || e.issue.startsWith('manuel_') ? 'etat-envoi' : 'etat-attention'}>{e.issue ?? 'à traiter'}</Marqueur>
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
  envoi_manuel_incertain: 'Refusé : un message manuel de ce fil est d\'issue incertaine. Vérifier dans Gmail, puis lever le blocage (administration).',
  // Lot L7a : relance du flux et levée d'un blocage.
  reserve_admin: 'Refusé : réservé aux adresses d\'administration.', confirmation_requise: 'Refusé : la case de confirmation n\'était pas cochée.',
  verification_requise: 'Refusé : cocher la vérification dans Gmail.', plus_ambigu: 'Rien à lever : le message n\'est plus d\'issue incertaine.',
  fil_invalide: 'Refusé : identifiant de fil invalide.', jeton_absent: 'Refusé : le serveur n\'a pas de jeton de déclenchement (GITHUB_JETON_DECLENCHEUR).',
  fil_ecarte: 'Refusé : ce fil n\'est pas une demande à décider (rebond, réponse automatique, notre adresse).',
  envoi_automatique_en_attente: 'Refusé : une réponse automatique est planifiée, prévue ou d\'issue inconnue sur ce fil.',
  message_manuel_en_attente: 'Refusé : un message manuel attend sur ce fil.',
  message_manuel_incertain: 'Refusé : un message manuel de ce fil est d\'issue incertaine. Vérifier dans Gmail, puis lever le blocage.',
  ticket_f1_en_cours: 'Refusé : un ticket Futurlog de ce fil est en cours ou d\'issue inconnue.',
  reponse_deja_partie: 'Refusé : notre réponse est déjà partie après le dernier message de la cliente.',
  valeur_invalide: 'Refusé : valeur invalide.', auteur_invalide: 'Refusé : adresse de session illisible.',
};
const RELANCE: Record<string, string> = {
  accepte: 'Flux relancé : GitHub a accepté le passage de ce fil. Il attend la fin d\'un passage en cours (10 minutes au plus), puis décide le fil. Si aucune décision n\'apparaît dans la chronologie, voir la page Passages et l\'onglet Actions.',
  ambigu: 'Issue inconnue : GitHub n\'a pas répondu à temps. Vérifier l\'onglet Actions avant de relancer.',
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
    leve: 'Blocage levé : le message est noté non parti (journalisé). Le fil peut recevoir un nouveau message ou être relancé.',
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

// « Relancer le flux » (lot L7a) : le service redécide ce fil dans le mode en vigueur, après correction de la cause (modèle, état, réglage).
// Administration seulement (une re-décision peut faire partir un envoi) ; contrôles refaits côté serveur et par le passage.
function Relancer({ dossierId, fils, role }: { dossierId: number; fils: string[]; role: Role }) {
  if (fils.length === 0) return null;
  const jeton = jetonDeclencheur(process.env) !== null;
  const raison = role !== 'admin' ? 'Réservé aux adresses d\'administration.' : !jeton ? 'Indisponible : le serveur n\'a pas de jeton de déclenchement (GITHUB_JETON_DECLENCHEUR).' : null;
  return (
    <Section titre="Relancer le flux" id="titre-relance" action={<span className="code secondaire">mode en vigueur</span>}>
      <form action={relancer} className="crm-repondre carte" data-relance={raison === null ? 'actif' : 'desactive'}>
        <input type="hidden" name="dossier" value={dossierId} />
        <fieldset className="rg-fieldset" disabled={raison !== null}>
          {fils.length === 1 ? <input type="hidden" name="fil" value={fils[0]} /> : (
            <label className="crm-champ"><span className="caption-mono secondaire">Fil</span>
              <select name="fil" className="champ" required>{fils.map((f) => <option key={f} value={f}>{f}</option>)}</select>
            </label>
          )}
          <p className="secondaire crm-sans-marge">Refusé si une réponse est en cours, d&apos;issue incertaine ou déjà partie après le dernier message de la cliente.</p>
          <label className="rg-case">
            <input type="checkbox" name="confirme" value="oui" required />
            <span>Je confirme : le service redécide ce fil maintenant, dans le mode en vigueur ; en envoi, un ticket Futurlog peut être ouvert tout de suite, l&apos;e-mail part au passage suivant</span>
          </label>
          <button type="submit" className="bouton bouton-secondaire">Relancer le flux</button>
        </fieldset>
        {raison !== null && <p className="secondaire crm-sans-marge" role="note">{raison}</p>}
      </form>
    </Section>
  );
}

export default async function Dossier({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const brut = (await params).id;
  if (!/^\d{1,9}$/.test(brut)) notFound();
  // Réglage illisible (écriture hors de l'application) : l'envoi manuel est fermé et le dossier reste lisible ; jamais une erreur 500 sur tous les dossiers.
  const lireReglages = reglagesEnvoiManuel(base().db).then((r) => ({ ...r, illisible: false }), () => ({ arret: false, actif: false, illisible: true }));
  const [vue, reglages, q, session] = await Promise.all([dossier(lecteurSql(base().db), Number(brut)), lireReglages, searchParams, auth()]);
  const adresse = session?.user?.email ?? '';
  const role: Role = roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN) ?? 'equipe';
  if (vue === null) notFound();
  const refus = typeof q.refus === 'string' ? q.refus : null;
  const manuel = typeof q.manuel === 'string' ? q.manuel : null;
  const messagesManuel = MANUEL(typeof q.depart === 'string' ? q.depart : null);
  const manuelTexte = manuel !== null && Object.hasOwn(messagesManuel, manuel) ? messagesManuel[manuel]! : null;
  const relance = typeof q.relance === 'string' ? q.relance : null;
  const relanceTexte = relance === null ? null : Object.hasOwn(RELANCE, relance) ? RELANCE[relance]! : `Relance refusée par GitHub (${relance.replace(/^refus_/, '')}).`;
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
      {relanceTexte !== null && <p className={`crm-message-etat ${relance === 'accepte' ? 'etat-envoi' : 'etat-attention'}`} role="status">{relanceTexte}</p>}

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
                <Evenement e={e} dossierId={d.id} role={role} />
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

      <Relancer dossierId={d.id} fils={fils} role={role} />
    </>
  );
}
