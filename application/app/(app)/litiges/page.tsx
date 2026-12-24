// « Litiges » (LITIGES-FUTURLOG-1222, puis LITIGES-SUIVI-1223) : trois vues par lien. « Avec Futurlog » : les tickets du logisticien encore ouverts,
// avec le côté cliente de chacun, puis l'argent à réclamer. « Avec les clientes » : les demandes encore ouvertes qui portent un litige. « Réglés » :
// litiges notés clos et tickets résolus. Régler une demande côté cliente ne ferme ni le ticket ni le litige noté.
// Base seule, aucune lecture externe au rendu. Lecture seule ici ; les clics passent par commandes-litiges.ts. Rien n'est envoyé. Table des litiges
// absente (déploiement avant migration) : les tickets restent, la partie argent le dit.
import Link from 'next/link';
import { EnTete, EtatVide } from '../../../lib/affichage.tsx';
import { base } from '../../../lib/base.ts';
import { PAR_PAGE } from '../../../lib/demandes-base.ts';
import { compterResolus, lireDemandesEnLitige, lireResolus, lireTicketsOuverts, nomsGardes } from '../../../lib/litiges-suivi-base.ts';
import { LITIGES, retourLitige } from '../../../lib/vocabulaire-litiges.ts';
import { ListeDemandesLitige, ListePropositions, ListeTickets, SectionLitiges, TexteFuturlog, TotauxLitiges } from '../../../components/litiges-vues.tsx';
import { listerLitiges, propositionsLitiges, tableLitigesPresente } from '../../../../store/litiges.ts';
import type { LitigeLu } from '../../../../store/litiges.ts';
import { hacheurDeLEnvironnement } from '../../../../store/ventes.ts';
import { ajouterAuxLitiges, changerEtat, corrigerLitige, ecarterProposition, noterDepuisTicket } from './commandes-litiges.ts';
import '../dossiers/demandes.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: LITIGES.ongletNavigateur };

const ACTIONS = { ajouter: ajouterAuxLitiges, ecarter: ecarterProposition, changer: changerEtat, corriger: corrigerLitige, noter: noterDepuisTicket };
const VUES = ['futurlog', 'clientes', 'regles'] as const;
const FILTRES = ['attente', 'chezFuturlog', 'tous'] as const;
const STATUTS_FILTRE = { attente: ['attente_nous'], chezFuturlog: ['en_cours', 'attente_futurlog'], tous: null } as const;
const CLOS = ['regle', 'refuse', 'sans_suite'];

const parmi = <T extends string>(valeurs: readonly T[], brut: unknown, defaut: T): T => valeurs.find((v) => v === brut) ?? defaut;

export default async function PageLitiges({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams;
  const vue = parmi(VUES, q.vue, 'futurlog');
  const filtre = parmi(FILTRES, q.filtre, 'tous');
  const page = typeof q.page === 'string' && /^[1-9]\d{0,3}$/.test(q.page) ? Number(q.page) : 1;
  const note = retourLitige(typeof q.litige === 'string' ? q.litige : null);
  const maintenant = new Date();
  const handle = process.env.SHOPIFY_STORE_HANDLE ?? '';
  const { db } = base();
  const entete = <EnTete titre={LITIGES.titre} phrase={LITIGES.intro} />;
  const presente = await tableLitigesPresente(db).catch(() => null);
  if (presente === null) return <>{entete}<EtatVide>{LITIGES.illisible}</EtatVide></>;
  const [litiges, ouverts, demandes, nResolus] = await Promise.all([
    presente ? listerLitiges(db).catch((): null => null) : Promise.resolve<LitigeLu[]>([]),
    lireTicketsOuverts(db, maintenant).catch(() => null),
    lireDemandesEnLitige(db, maintenant, presente).catch(() => null),
    compterResolus(db, maintenant).catch(() => null),
  ]);
  const clos = (litiges ?? []).filter((l) => CLOS.includes(l.etat));
  const comptes = { futurlog: ouverts?.length, clientes: demandes?.length, regles: nResolus === null || litiges === null ? undefined : nResolus + clos.length };
  const illisible = <p className="message-etat etat-attention" role="status">{LITIGES.illisible}</p>;

  let corps;
  if (vue === 'clientes') {
    const vues = demandes?.slice((page - 1) * PAR_PAGE, page * PAR_PAGE) ?? null;
    const noms = vues === null ? new Map<string, string>() : await nomsGardes(db, vues.map((d) => d.client)).catch(() => new Map<string, string>());
    corps = demandes === null || vues === null ? illisible : (
      <>
        <ListeDemandesLitige demandes={vues} noms={noms} handle={handle} />
        <Pages vue={vue} page={page} total={demandes.length} />
      </>
    );
  } else if (vue === 'regles') {
    const resolus = await lireResolus(db, maintenant, page).catch(() => null);
    corps = (
      <>
        {!presente ? <p className="message-etat etat-attention" role="status">{LITIGES.indisponible}</p>
          : litiges === null ? illisible : <SectionLitiges cle="clos" titre={LITIGES.clos} vide={LITIGES.videClos} litiges={clos} actions={ACTIONS} />}
        <section className="section" aria-labelledby="titre-resolus" data-litiges="resolus">
          <h2 id="titre-resolus" className="display-sm">{LITIGES.ticketsResolus}</h2>
          {resolus === null || nResolus === null ? illisible : (
            <>
              <ListeTickets tickets={resolus} litiges={presente ? litiges : null} maintenant={maintenant} handle={handle} actions={ACTIONS} vide={LITIGES.videResolus} />
              <Pages vue={vue} page={page} total={nResolus} />
            </>
          )}
        </section>
      </>
    );
  } else {
    const statuts: readonly string[] | null = STATUTS_FILTRE[filtre];
    const garde = (s: readonly string[] | null) => (ouverts ?? []).filter((t) => s === null || s.includes(t.statut));
    const candidats = presente ? await (async () => propositionsLitiges(db, hacheurDeLEnvironnement().commande))().catch(() => null) : null;
    const etats = (...e: string[]) => (litiges ?? []).filter((l) => e.includes(l.etat));
    const [aReclamer, reclames] = [etats('a_reclamer'), etats('reclame', 'accepte')];
    // Une section vide n'a pas de titre : les phrases de ce qui est vide tiennent sur une ligne.
    const vides = [candidats?.length === 0 ? LITIGES.videAVerifier : null, aReclamer.length === 0 ? LITIGES.videAReclamer : null, reclames.length === 0 ? LITIGES.videReclames : null].filter((x) => x !== null);
    corps = (
      <>
        <section className="section" aria-label={LITIGES.onglets.futurlog} data-litiges="tickets">
          <nav className="segmente" aria-label={LITIGES.filtres.libelle}>
            {FILTRES.map((f) => (
              <Link key={f} href={f === 'tous' ? '/litiges' : `/litiges?filtre=${f}`} aria-current={f === filtre ? 'page' : undefined} data-filtre={f}>
                {LITIGES.filtres[f]}{ouverts !== null && ` (${garde(STATUTS_FILTRE[f]).length})`}
              </Link>
            ))}
          </nav>
          <p className="caption secondaire marge-nulle">{LITIGES.ordre}</p>
          {ouverts === null ? illisible
            : <ListeTickets tickets={garde(statuts)} litiges={presente ? litiges : null} maintenant={maintenant} handle={handle} actions={ACTIONS} vide={LITIGES.videTickets} />}
        </section>
        <h2 className="display-md">{LITIGES.argent}</h2>
        {!presente ? <EtatVide>{LITIGES.indisponible}</EtatVide> : litiges === null ? illisible : (
          <>
            <TotauxLitiges litiges={litiges} />
            {candidats?.length !== 0 && <ListePropositions candidats={candidats} actions={ACTIONS} />}
            {aReclamer.length > 0 && <SectionLitiges cle="a_reclamer" titre={LITIGES.aReclamer} litiges={aReclamer} actions={ACTIONS} />}
            <TexteFuturlog litiges={aReclamer} />
            {reclames.length > 0 && <SectionLitiges cle="reclames" titre={LITIGES.reclames} litiges={reclames} actions={ACTIONS} />}
            {vides.length > 0 && <p className="secondaire marge-nulle" data-vide>{vides.join(' ')}</p>}
          </>
        )}
      </>
    );
  }
  return (
    <>
      {entete}
      {note !== null && <p className={`message-etat ${note.erreur ? 'etat-attention' : 'etat-envoi'}`} role="status" data-note-litige={String(q.litige)}>{note.texte}</p>}
      <nav className="onglets" aria-label={LITIGES.onglets.libelle}>
        {VUES.map((v) => (
          <Link key={v} href={v === 'futurlog' ? '/litiges' : `/litiges?vue=${v}`} className="onglet" aria-current={v === vue ? 'page' : undefined} data-vue={v}>
            {LITIGES.onglets[v]}{comptes[v] !== undefined && ` (${comptes[v]})`}
          </Link>
        ))}
      </nav>
      {corps}
    </>
  );
}

function Pages({ vue, page, total }: { vue: 'clientes' | 'regles'; page: number; total: number }) {
  if (page === 1 && total <= PAR_PAGE) return null;
  return (
    <nav className="pagination" aria-label={LITIGES.pages}>
      {page > 1 && <Link className="bouton bouton-secondaire" href={`/litiges?vue=${vue}&page=${page - 1}`}>{LITIGES.precedents}</Link>}
      {page * PAR_PAGE < total && <Link className="bouton bouton-secondaire" href={`/litiges?vue=${vue}&page=${page + 1}`}>{LITIGES.suivants}</Link>}
    </nav>
  );
}
