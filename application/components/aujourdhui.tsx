// Écran Aujourd'hui (lot U3, docs/ux-equipe.md §3.1) : savoir en dix secondes ce qui attend une réponse, et ce que le service a fait sans vous.
// Dans l'ordre : salutation et date, phrase longue d'état (même table de vérité que la barre du haut, lib/etat-service.ts), « À vous de
// répondre » (demandes en exception non réglées, les plus anciennes d'abord, cinq au plus, sans borne de date), « Demander à l'agent » en grand
// (lot P1, portée boutique, absent si l'agent est coupé), « Depuis 24 h » (phrase rédigée selon le mode), puis ventes et colis immobiles (lectures du lot U2).
//
// Composant serveur. Chaque bloc a son Suspense : la page s'affiche sans attendre Gmail ni Shopify. Aucune valeur supposée : une lecture en échec
// se dit (SourceIndisponible, rôle passé explicitement), une donnée absente ne produit pas de bloc. Mots : lib/vocabulaire-equipe.ts (AUJOURDHUI) ;
// phrases composées et calculs purs : lib/aujourdhui.ts. Le rôle `admin` voit le même écran ; ses détails techniques sont ajoutés par la page.
import { BoutonAction } from './conversation-client.tsx';
import { toutActualiser } from '../app/(app)/actualisation/commandes-actualisation.ts';
import Link from 'next/link';
import { Suspense, cache } from 'react';
import type { ReactNode } from 'react';
import { and, desc, eq, gte, inArray, isNull, not, sql } from 'drizzle-orm';
import { reglagesEnvoiManuel } from '../../store/db.ts';
import { lectureRetenue } from '../../store/categories.ts';
import { decisions, ecartes, envois, passages } from '../../store/schema.ts';
import { filsAbandonnes, lireFilsAbandonnesRecents, lireReprisesOuvertes } from '../../store/reprises-api.ts';
import { prochainPassage } from '../../core/route/calendrier.ts';
import { phraseAbandons, phrasePassageEnEchec, phrasesReprises, REPRISES } from '../lib/reprises-vue.ts';
import {
  SANS_FILTRE, categorieEnBase, conditionsFile, decisionDeLExecuteur, exceptionNonTraitee, reglages,
} from '../../store/tableau.ts';
import type { Lu, ReglagesLus } from '../../store/tableau.ts';
import type { Role } from '../../store/reglages.ts';
import { base } from '../lib/base.ts';
import { Marqueur, SourceIndisponible, Squelette } from '../lib/affichage.tsx';
import { MarqueurUrgente } from './marqueur-etat.tsx';
import { LienCommande } from './crm.tsx';
import { ExtraitCliente } from './extrait-cliente.tsx';
import { traiter } from '../app/(app)/exceptions/commandes-exceptions.ts';
import {
  DEUX_POINTS, autresColis, dateDuJour, depuisQuand, extraitDeLaCliente, nomReel, phraseColis, phraseEnlevements, phraseJournee, phraseRepondueSeule, phraseSansDossier, phraseSuiviInterrompu,
  reponduDansGmail, requeteReponduesSeule, salutation, ventesAffichees,
} from '../lib/aujourdhui.ts';
import type { MessageLu } from '../lib/aujourdhui.ts';
import { jetonDeclencheur } from '../lib/declencheur.ts';
import { DELAI_PASSAGE_MS, departPrevu } from '../lib/envoi-manuel.ts';
import { phraseEtat } from '../lib/etat-service.ts';
import type { PhraseEtat } from '../lib/etat-service.ts';
import { boiteSav, lireColisImmobiles, lireFils } from '../lib/lecture-directe.ts';
import { libelleVentesAujourdhui, lireVentesEquipe } from '../lib/ventes-agregees.ts';
import { clientesDesDecisions, nomAffiche, nomsDesClientes } from '../lib/noms-clients.ts';
import type { NomsClients } from '../lib/noms-clients.ts';
import { nomLuDuFil } from '../lib/nom-affiche.ts';
import { estAdresseBrowX } from '../../jobs/entree.ts';
import { DemanderAgentGrand } from './demander-agent.tsx';
import { nombreAValider } from '../../store/remboursements.ts';
import { attendLaCliente } from '../lib/remboursements-attente.ts';
import { envoisEnEchec } from '../../store/emails-auto.ts';
import { nombreAConfirmer } from '../../store/gestes.ts';
import { LienDemandesAConfirmer } from './demandes-a-confirmer.tsx';
import { LienGestes } from './fiche-geste.tsx';
import { nombreDemandesAConfirmer } from '../lib/a-confirmer.ts';
import { LienRemboursements } from './fiche-remboursement.tsx';
import { decisionsLuesDesDossiers, requeteAVousAccueil, sujetsDesDossiers } from '../lib/demandes-base.ts';
import type { DecisionLueDuFil } from '../lib/demandes-base.ts';
import { etiquettesDesDemandes } from '../lib/etiquettes.ts';
import { SujetEtEtiquettes } from './etiquettes.tsx';
import { filDejaLu, sujetAffiche, titreDate } from '../lib/demandes.ts';
import { derniereTournee, lireSynthese, lireValidations } from '../lib/synthese-base.ts';
import { dateTournee } from '../lib/synthese.ts';
import { SYNTHESE } from '../lib/vocabulaire-synthese.ts';
import { ChiffresSynthese } from './synthese-tournee.tsx';
import './synthese-tournee.css';
import { agentBoutiqueOuvert } from './agent-boutique.ts';
import { AGENT_BOUTIQUE, AUJOURDHUI, BOUTONS, NAVIGATION, PHRASES, REMBOURSEMENT, SUJET_AUTRE } from '../lib/vocabulaire-equipe.ts';
import { raisonExacte, sujetAffine, CLIENTE_A_REECRIT } from '../lib/vocabulaire-categories.ts';
import { lireSousCategoriesDeDossiers } from '../../store/sous-categories-lues.ts';
import type { SousCategorieLue } from '../../store/sous-categories-lues.ts';
import { after } from 'next/server';

const JOUR_MS = 86_400_000;
export const DEMANDES_AFFICHEES = 5;
// Demandes comptées au plus pour « Voir les N » : au-delà, le lien ne donne pas de nombre plutôt qu'un nombre faux.
export const DEMANDES_COMPTEES_MAX = 500;

// --- État du service : les mêmes lectures et la même fonction que la barre du haut (components/etat-service.tsx) ---
// Lecture en cache pour la requête (phrase du jour et « Depuis 24 h ») ; la barre du haut a son propre cache, non exporté (lot U1) : les
// réglages sont donc lus deux fois par affichage. Exporter le lecteur de components/etat-service.tsx supprimerait la seconde lecture.

const lireEtat = cache(async (): Promise<PhraseEtat> => {
  const { db } = base();
  const [r, manuel] = await Promise.all([
    reglages(db).catch((): ReglagesLus | null => null),
    reglagesEnvoiManuel(db).then((m): Lu<boolean> => ({ valeur: m.actif }), (e: unknown): Lu<boolean> => ({ illisible: e instanceof Error ? e.message : 'illisible' })),
  ]);
  const maintenant = new Date();
  return phraseEtat({
    reglages: r, envoiManuelActif: manuel, jeton: jetonDeclencheur(process.env) !== null,
    departImmediat: departPrevu(maintenant).getTime() - maintenant.getTime() <= DELAI_PASSAGE_MS,
  });
});

async function PhraseDuJour() {
  const p = await lireEtat();
  // En pause ou réglages illisibles : la phrase devient un avis (famille échec) ; sinon c'est l'équipière qui parle, en texte courant.
  const avis = p.cas !== 'marche';
  return (
    <div className={avis ? 'aj-etat aj-etat-avis' : 'aj-etat'} data-cas={p.cas} role={avis ? 'status' : undefined}>
      {p.longue.map((t) => <p key={t} className="body-md">{t}</p>)}
    </div>
  );
}

// --- À vous de répondre ---

interface Demande {
  dossier: number;
  depuis: Date; // décision d'exception non réglée la plus ancienne de la demande, sinon le dernier message lu : sert à reconnaître une réponse tapée dans Gmail
  recuLe: Date; // la date affichée, la même que la liste des demandes (lib/demandes-base.ts dateDemandeEnBase) : le dernier message de la cliente chez Gmail, sinon l'heure de lecture
  recuSource: 'gmail' | 'lecture';
  derniere: number | null; // exception à montrer (la plus récente du routeur, sinon celle de l'exécuteur), sinon la dernière décision
  nombre: number; // exceptions non réglées : « C'est réglé » d'ici n'en règle qu'une, il n'est proposé que pour une seule (jamais pour 0)
  urgente?: boolean; // une décision du routeur l'a marquée urgente (lib/demandes-base.ts urgenteEnBase, la même lecture que Demandes)
}
interface LigneDemande {
  depuis: Date;
  recuLe: Date;
  recuSource: 'gmail' | 'lecture';
  decision: number; // l'exception : raison, geste « C'est réglé »
  source: number; // décision qui dit le sujet et la cliente : l'exception, ou la dernière décision du routeur du dossier (exception de l'exécuteur)
  dossier: number;
  fil: string;
  nombre: number;
  sujet: string;
  cleSujet: string | null; etiquettes: readonly string[]; // lib/etiquettes.ts
  raison: string | null;
  urgente: boolean;
}

// Demandes en attente : l'ensemble « À vous de répondre » de la référence (lib/demandes-base.ts, requeteAVousAccueil : même ensemble et même
// compte que /dossiers?vue=a-vous), une ligne par demande, les urgentes puis les plus anciennes d'abord, sans borne de date (une cliente sans réponse ne
// disparaît jamais en silence). Une exception sans dossier (conversation rattachée à aucune demande : requeteDecision, store/db.ts) n'a ni page ni suite possible
// pour l'équipe : comptée à part (une par conversation) et dite en mots, jamais nommée ni comptée dans « Voir les N ».
async function demandesEnAttente(recents: boolean): Promise<{ demandes: Demande[]; plus: boolean; sansPage: number }> {
  const { db } = base();
  const enAttente = and(conditionsFile({ ...SANS_FILTRE, exception: true }), exceptionNonTraitee);
  const [lignes, [sans]] = await Promise.all([
    requeteAVousAccueil(db, new Date(), DEMANDES_COMPTEES_MAX + 1, recents),
    db.select({ n: sql<number>`count(distinct ${decisions.filId})`.mapWith(Number) }).from(decisions).where(and(enAttente, isNull(decisions.dossierId))),
  ]);
  return { demandes: lignes.slice(0, DEMANDES_COMPTEES_MAX), plus: lignes.length > DEMANDES_COMPTEES_MAX, sansPage: sans?.n ?? 0 };
}

async function lignesDe(demandes: Demande[]): Promise<LigneDemande[]> {
  if (demandes.length === 0) return [];
  const { db } = base();
  const lues = await db.select({
    id: decisions.id, fil: decisions.filId, a: decisions.intentionA, b: decisions.intentionB, motif: decisions.motif, langue: decisions.langue,
    executeur: sql<boolean>`${decisionDeLExecuteur}`,
  }).from(decisions).where(inArray(decisions.id, demandes.flatMap((d) => (d.derniere === null ? [] : [d.derniere]))));
  const par = new Map(lues.map((l) => [l.id, l]));
  // Lot « catégorie jamais perdue » : la décision montrée peut être une réponse tapée dans Gmail (`fil_humain`), sans lecture ni n° ; ou une exception
  // de l'exécuteur des envois (envoi:, ticket:, decision:, manuel:), sans lecture ni n°. Le sujet, la cliente et le n° viennent de ce que sait le
  // DOSSIER (store/categories.ts lectureRetenue : dernière décision classée du routeur, hors rejeu) ; aucune : la décision montrée elle-même.
  const dossiersIds = [...new Set(demandes.map((d) => d.dossier))];
  const [lues2, sujets, sousLues] = await Promise.all([
    decisionsLuesDesDossiers(db, dossiersIds).catch(() => new Map<number, DecisionLueDuFil[]>()),
    sujetsDesDossiers(db, dossiersIds).catch(() => new Map<number, string | null>()),
    // Détail de « Autre » : ligne de sous_categories de la dernière décision du dossier qui en porte une (IA ou route d'ombre), sinon son motif.
    lireSousCategoriesDeDossiers(db, dossiersIds).catch(() => new Map<number, SousCategorieLue>()),
  ]);
  const etiquettes = await etiquettesDesDemandes(db, dossiersIds.map((id) => ({ id, sujet: sujets.get(id) ?? null })), boiteSav(process.env));
  return demandes.flatMap((d) => {
    const l = d.derniere === null ? undefined : par.get(d.derniere);
    if (l === undefined) return [];
    const retenue = lectureRetenue(lues2.get(d.dossier) ?? []);
    const source = retenue.source ?? l.id;
    const cle = sujets.get(d.dossier) ?? null;
    const dossierLues = lues2.get(d.dossier) ?? [];
    const decisionMontree = dossierLues.find((x) => x.id === l.id);
    const dejaLu = decisionMontree !== undefined && filDejaLu({ id: l.id, le: decisionMontree.le, filId: l.fil }, dossierLues.map((x) => ({ id: x.id, le: x.le, filId: x.fil, motif: x.motif ?? '' })));
    // « À vous » : une réponse tapée dans Gmail (`fil_humain`) qui revient ici veut dire que la cliente a réécrit après (Simon, 2026-12-15).
    const raison = l.motif === 'fil_humain' ? CLIENTE_A_REECRIT : raisonExacte(l.motif, { a: l.a, b: l.b, langue: l.langue ?? retenue.langue, filDejaLu: dejaLu });
    return [{
      depuis: d.depuis, recuLe: d.recuLe, recuSource: d.recuSource, decision: l.id, source, dossier: d.dossier, fil: l.fil, nombre: d.nombre, urgente: d.urgente === true,
      sujet: sujetAffine(cle === null ? SUJET_AUTRE : sujetAffiche(cle), sousLues.get(d.dossier), true),
      cleSujet: cle, etiquettes: etiquettes.get(d.dossier) ?? [],
      // La raison générique (« Demande à lire ») n'apprend rien de plus que la ligne elle-même : tue.
      // Sans exception en attente (prise, envoi incertain), le motif de la dernière décision n'est pas une raison d'attendre.
      raison: d.nombre === 0 || raison === null || raison === PHRASES.motifALire ? null : raison,
    }];
  });
}

function SansPage({ n, role, seule }: { n: number; role: Role; seule: boolean }) {
  if (n === 0) return null;
  // L'administration a un geste (Exceptions, toutes périodes) ; l'équipe, aucun : la phrase le dit, sans mot de code.
  if (role === 'admin') {
    return (
      <p className="aj-sans-page" data-sans-page={n}>
        {n} exception{n > 1 ? 's' : ''} sans dossier en attente{DEUX_POINTS}<Link href="/exceptions?periode=tout">{n > 1 ? 'les' : 'la'} régler dans Exceptions</Link>
      </p>
    );
  }
  return <p className="aj-sans-page" data-sans-page={n}>{phraseSansDossier(n, seule)}</p>;
}

async function AVousDeRepondre({ role, recents }: { role: Role; recents: boolean }) {
  const { demandes, plus, sansPage } = await demandesEnAttente(recents);
  if (demandes.length === 0) {
    // Rien pour l'équipe ; une demande sans page attend Simon : l'état vide reste vrai (« Rien ne vous attend »), la phrase suit.
    return (
      <>
        <div className="etat-vide-ligne aj-vide" data-vide="a-vous"><p className="body-md">{PHRASES.vide}</p></div>
        <SansPage n={sansPage} role={role} seule />
      </>
    );
  }
  const lignes = await lignesDe(demandes.slice(0, DEMANDES_AFFICHEES));
  const maintenant = new Date();
  const total = demandes.length;
  return (
    <>
      <p className="aj-ordre secondaire marge-nulle">
        <Link href={recents ? '/' : '/?ordre=recents'} data-ordre={recents ? 'recents' : 'anciens'}>{recents ? 'Voir les plus anciennes d’abord' : 'Voir les plus récentes d’abord'}</Link>
      </p>
      <Suspense fallback={<ListeDemandes lignes={lignes} maintenant={maintenant} role={role} noms={undefined} fils={undefined} />}>
        <ListeNommee lignes={lignes} maintenant={maintenant} role={role} />
      </Suspense>
      {(total > DEMANDES_AFFICHEES || plus) && (
        <p className="aj-voir-toutes">
          {/* Demandes (lot U4) : le filtre « À vous de répondre » de la liste (vue=a-vous) ; au-delà de 500, pas de nombre plutôt qu'un faux. */}
          <Link href="/dossiers?vue=a-vous" data-total={plus ? `${total}+` : total}>{plus ? NAVIGATION.demandes : AUJOURDHUI.voirToutes(total)}</Link>
        </p>
      )}
      <SansPage n={sansPage} role={role} seule={false} />
    </>
  );
}

interface FilLu { extrait: string | null; messages: MessageLu[]; nomMail: string | null } // nomMail : nom lu dans l'e-mail de la cliente (repli du nom Shopify)

// Noms (Shopify) et conversations (Gmail), lus en même temps après le premier rendu ; chacun en échec se dit sans masquer l'autre.
async function ListeNommee({ lignes, maintenant, role }: { lignes: LigneDemande[]; maintenant: Date; role: Role }) {
  const [noms, lus] = await Promise.all([
    clientesDesDecisions(lignes.map((l) => l.source)).then(async (c) => ({ c, n: await nomsDesClientes(c) })).catch(() => null),
    lireFils(process.env, [...new Set(lignes.map((l) => l.fil))], { garde: { db: base().db, differer: after } }),
  ]);
  const boite = boiteSav(process.env);
  const fils = lus.etat === 'ok'
    ? new Map(lus.valeur.fils.map((f): [string, FilLu] => [f.id, {
      extrait: extraitDeLaCliente(f.messages, boite), messages: f.messages, nomMail: nomLuDuFil(f.messages, (a) => boite !== null && estAdresseBrowX(a.trim(), boite)),
    }]))
    : null;
  return (
    <>
      <ListeDemandes
        lignes={lignes} maintenant={maintenant} role={role} boite={boite}
        noms={noms === null ? null : { noms: noms.n, empreinte: (id) => noms.c.get(id)?.empreinte ?? null }}
        fils={fils}
      />
      {lus.etat !== 'ok' && <SourceIndisponible source="Gmail" lecture={lus} role={role} />}
    </>
  );
}

// `noms` / `fils` : undefined pendant la lecture (squelette), null si la source n'a pas répondu.
function ListeDemandes({ lignes, maintenant, role, noms, fils, boite = null }: {
  lignes: LigneDemande[]; maintenant: Date; role: Role; boite?: string | null;
  noms: { noms: NomsClients; empreinte: (decision: number) => string | null } | null | undefined;
  fils: Map<string, FilLu> | null | undefined;
}) {
  const vues = lignes.map((l) => {
    const fil = fils === undefined ? undefined : fils?.get(l.fil) ?? null;
    return {
      l,
      nom: noms === undefined ? null : nomAffiche(noms?.noms ?? null, noms?.empreinte(l.source) ?? null, role, fil?.nomMail ?? null),
      extrait: fil === undefined ? undefined : fil?.extrait ?? null,
      repondu: fil != null && reponduDansGmail(fil.messages, boite, l.depuis),
    };
  });
  // Une seule action en encre par écran : la première demande à laquelle il reste à répondre ; les autres en lien discret, la ligne entière cliquable.
  const encre = vues.findIndex((v) => !v.repondu);
  return (
    <ol className="aj-demandes">
      {vues.map(({ l, nom, extrait, repondu }, i) => {
        const lu = nomReel(nom);
        return (
          <li key={l.decision} className="aj-demande" data-demande={l.dossier} data-repondu={repondu ? 'oui' : undefined}>
            <div className="aj-demande-corps">
              <p className="aj-qui">
                {nom === null ? <span className="squelette aj-squelette-nom" aria-hidden="true" /> : <span className="fort aj-nom">{nom}</span>}
                {l.urgente && <span className="aj-urgente"><MarqueurUrgente /></span>}
                <span className="aj-sujet"><SujetEtEtiquettes sujet={l.cleSujet} libelle={l.sujet} cles={l.etiquettes} /></span>
                {repondu
                  ? <span className="aj-raison"><Marqueur famille="etat-envoi">{AUJOURDHUI.reponduDansGmail}</Marqueur></span>
                  : l.raison !== null && <span className="aj-raison"><Marqueur famille="etat-attention">{l.raison}</Marqueur></span>}
              </p>
              {extrait === undefined
                ? <span className="squelette aj-squelette-extrait" aria-hidden="true" />
                // Fermant collé au dernier mot ; texte coupé : posé après « … » (components/extrait-cliente.tsx).
                : extrait !== null && <ExtraitCliente texte={extrait} />}
            </div>
            <div className="aj-action">
              <time className="aj-age" dateTime={l.recuLe.toISOString()} title={titreDate(l.recuSource)} data-date-source={l.recuSource}>{l.recuSource === 'gmail' ? depuisQuand(l.recuLe, maintenant) : AUJOURDHUI.lueIlYa(depuisQuand(l.recuLe, maintenant))}</time>
              {repondu && l.nombre === 1
                ? (
                  // Geste existant (exceptions/commandes-exceptions.ts, traiter) : une exception marquée, retour sur la page de la demande.
                  <form action={traiter} className="aj-regle">
                    <input type="hidden" name="retour" value="dossier" /><input type="hidden" name="dossier" value={l.dossier} /><input type="hidden" name="decision" value={l.decision} />
                    <button type="submit" className="bouton bouton-secondaire" data-geste="traiter">{BOUTONS.regle}<span className="masque">{AUJOURDHUI.pourCliente(lu)}</span></button>
                  </form>
                )
                : (
                  // Réunion du 17/12 (« boutons redondants ») : la ligne entière ouvre la demande (lien étiré, aj-etire) ; seule la première à
                  // traiter garde un bouton, les autres disent l'action en lien discret.
                  <Link href={`/dossiers/${l.dossier}`} className={i === encre ? 'bouton bouton-principal aj-etire' : 'aj-lien-ligne aj-etire'}>
                    {BOUTONS.lireEtRepondre}<span className="masque">{AUJOURDHUI.aCliente(lu)}</span>
                  </Link>
                )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

// --- Depuis 24 h ---

const RAISONS_ROBOTS = ['rebond', 'reponse_automatique'] as const; // écartés de robots ; « vide » et « propre_adresse » ne sont pas des e-mails reçus

async function compterJournee(maintenant: Date) {
  const { db } = base();
  const depuis = new Date(maintenant.getTime() - JOUR_MS);
  const [[d], [e], [r]] = [
    await db.select({
      lus: sql<number>`count(*)`.mapWith(Number),
      ignores: sql<number>`count(*) filter (where ${categorieEnBase} in ('spam', 'automatique'))`.mapWith(Number),
    }).from(decisions).where(and(conditionsFile({ ...SANS_FILTRE, depuis }), not(decisionDeLExecuteur))),
    await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(ecartes)
      .where(and(gte(ecartes.vuLe, depuis), inArray(ecartes.raison, [...RAISONS_ROBOTS]))),
    // Clientes à qui le service a répondu seul, réponses d'attente exclues (lib/aujourdhui.ts, requeteReponduesSeule).
    await requeteReponduesSeule(db, depuis),
  ];
  const robots = e?.n ?? 0;
  return {
    journee: { lus: (d?.lus ?? 0) + robots, ignores: (d?.ignores ?? 0) + robots },
    repondues: r?.n ?? 0,
  };
}

async function DepuisVingtQuatreHeures() {
  const [etat, c] = await Promise.all([lireEtat(), compterJournee(new Date())]);
  const phrase = phraseJournee(c.journee);
  // « Répondu seule » : seulement si au moins un sujet est en réponse automatique (docs/ux-equipe.md §2) ; en observation, aucun compteur.
  const repond = etat.sujets.some((s) => s.etat === 'repond');
  const seule = repond ? phraseRepondueSeule(c.repondues) : null;
  if (phrase === null && seule === null) return null;
  return (
    <section className="aj-journee" aria-label={AUJOURDHUI.journee} data-repond={repond ? 'oui' : 'non'}>
      {phrase !== null && <p data-phrase="journee">{phrase}</p>}
      {seule !== null && <p data-phrase="repondue-seule">{seule}</p>}
    </section>
  );
}

// --- Ventes et colis immobiles ---

async function Ventes({ role }: { role: Role }) {
  const l = await lireVentesEquipe(process.env, base().db, new Date()); // agrégat quotidien, sinon repli en direct : le même chiffre que Mes chiffres
  if (l.etat !== 'ok') return <li className="aj-repere aj-repere-indisponible"><SourceIndisponible source="Shopify" lecture={l} role={role} /></li>;
  const v = ventesAffichees(l.valeur.courante, l.valeur.comparaison);
  const { libelle, mention } = libelleVentesAujourdhui(l.valeur.fraicheur);
  return (
    <li className="aj-repere" data-repere="ventes">
      <p className="aj-repere-texte">
        <span>{libelle}{DEUX_POINTS}<span className="aj-valeur">{v.valeur}</span></span>
        {v.comparaison !== null && <span className="aj-repere-detail">{v.comparaison}</span>}
        {mention !== null && <span className="aj-repere-detail" data-fraicheur="direct">{mention}</span>}
      </p>
      <Link href="/business" className="aj-repere-lien">{NAVIGATION.chiffres}</Link>
    </li>
  );
}

async function Colis({ role }: { role: Role }) {
  const maintenant = new Date();
  const l = await lireColisImmobiles(base().db, maintenant);
  if (l.etat !== 'ok') return <li className="aj-repere aj-repere-indisponible"><SourceIndisponible source="Le suivi des colis" lecture={l} role={role} /></li>;
  const c = l.valeur;
  const phrase = phraseColis(c);
  const interrompu = phraseSuiviInterrompu(c.suiviInterrompu);
  if (phrase === null && interrompu === null) return null;
  const enlevements = phrase === null ? null : phraseEnlevements(c.enlevements);
  const autre = autresColis(c.nombre, c.commandes.length);
  const autreInterrompu = autresColis(c.suiviInterrompu.nombre, c.suiviInterrompu.commandes.length);
  return (
    <>
      {phrase !== null && (
        // id `colis` : cible de « Voir les colis » et « Voir les N » dans les réponses de l'agent (lib/agent-sav.ts, lot P1).
        <li id="colis" className="aj-repere" data-repere="colis" data-immobiles={c.nombre}>
          <p className="aj-repere-texte">
            <span>{phrase}</span>
            {c.derniereObservation !== null && (
              <span className="aj-repere-detail">{AUJOURDHUI.colisVerifie(depuisQuand(c.derniereObservation, maintenant))}</span>
            )}
            {enlevements !== null && <span className="aj-repere-detail" data-enlevements={c.enlevements}>{enlevements}</span>}
          </p>
          {c.commandes.length > 0 && (
            // Pas encore de page « colis immobiles » : les n° de commande, chacun vers sa fiche.
            <details className="aj-colis">
              <summary className="aj-repere-lien">{AUJOURDHUI.lesVoir}</summary>
              <ul className="aj-colis-liste">
                {c.commandes.map((n) => (
                  <li key={n}><LienCommande numero={n} className="code" /></li>
                ))}
                {autre !== null && <li className="aj-colis-autres">{autre}</li>}
              </ul>
            </details>
          )}
        </li>
      )}
      {interrompu !== null && (
        // Groupe à part : l'état 40 figé n'est pas un colis « immobile » (Futurlog n'a plus mis l'état à jour). Repère `#colis` pris par l'autre ligne
        // quand elle existe, sinon par celle-ci, pour que « Voir les colis » arrive toujours quelque part.
        <li id={phrase === null ? 'colis' : undefined} className="aj-repere" data-repere="colis-interrompus" data-interrompus={c.suiviInterrompu.nombre}>
          <p className="aj-repere-texte"><span>{interrompu}</span></p>
          <details className="aj-colis">
            <summary className="aj-repere-lien">{AUJOURDHUI.lesVoir}</summary>
            <ul className="aj-colis-liste">
              {c.suiviInterrompu.commandes.map((n) => (
                <li key={n}><LienCommande numero={n} className="code" /></li>
              ))}
              {autreInterrompu !== null && <li className="aj-colis-autres">{autreInterrompu}</li>}
            </ul>
          </details>
        </li>
      )}
    </>
  );
}

// --- Demander à l'agent (lot P1, docs/ux-equipe.md §5) ---
// Même lecture du réglage que la barre du haut (une par requête). Coupé ou illisible : aucun bloc, aucun texte qui le remplace. Sous Suspense
// (fallback vide) : une lecture lente du réglage ne retient pas le reste d'Aujourd'hui ; le bloc vient après « À vous de répondre ».
async function BlocAgent() {
  if (!(await agentBoutiqueOuvert())) return null;
  return (
    <section className="section aj-agent" aria-labelledby="titre-agent">
      <h2 id="titre-agent" className="display-sm">{AGENT_BOUTIQUE.titre}</h2>
      <p className="body-md aj-agent-phrase">{AGENT_BOUTIQUE.phrase}</p>
      <DemanderAgentGrand titreId="titre-agent" />
    </section>
  );
}

// --- Remboursements à valider (H9, tranche 5) ---
// Une ligne seulement quand une fiche réelle attend le feu vert de l'équipe (les fiches d'essai n'attendent personne, store/remboursements.ts
// nombreAValider) ; lecture en échec : dite (components/fiche-remboursement.tsx LienRemboursements).
async function LienRemboursementsAujourdhui() {
  const n = await nombreAValider(base().db, attendLaCliente(new Date())).catch(() => null);
  return <LienRemboursements n={n} />;
}

// --- Synthèse de la dernière tournée (SYNTHESE-TOURNEE-1224) : ses chiffres, ce qui attend un accord, et la page qui détaille demande par demande. Aucune
// tournée : aucun bloc ; lecture en échec : dite.
async function BlocSynthese() {
  const { db } = base();
  const maintenant = new Date();
  try {
    const tournee = await derniereTournee(db);
    if (tournee === null) return null;
    const synthese = await lireSynthese(db, tournee.id, maintenant);
    const validations = await lireValidations(db, maintenant).catch(() => null);
    return (
      <section className="sy-bloc" aria-labelledby="titre-synthese" data-bloc="synthese">
        <h2 id="titre-synthese" className="display-sm">{SYNTHESE.titreAujourdhui}</h2>
        <p className="secondaire">{SYNTHESE.tournee(dateTournee(tournee.debut))}</p>
        {tournee.echec && <p className="message-etat etat-attention" role="status">{SYNTHESE.enEchec}</p>}
        <ChiffresSynthese s={synthese} />
        {validations === null ? <p>{SYNTHESE.validerIllisible}</p> : validations.length > 0 && <p className="fort" data-synthese="valider">{SYNTHESE.aValider(validations.length)}</p>}
        <Link href="/synthese" className="bouton bouton-secondaire" data-lien="synthese">{SYNTHESE.voir}</Link>
      </section>
    );
  } catch {
    return <p className="message-etat etat-attention" role="status" data-bloc="synthese">{SYNTHESE.illisible}</p>;
  }
}

// --- Actions à confirmer (H12 b, lot F) : « 2 actions à confirmer » dans « À vous », seulement quand une fiche réelle attend un clic ; lecture en
// échec : dite (components/fiche-geste.tsx LienGestes).
async function LienGestesAujourdhui() {
  const n = await nombreAConfirmer(base().db).catch(() => null);
  return <LienGestes n={n} />;
}

// Demandes déjà répondues où il reste un geste (A-CONFIRMER-1225) : elles ne sont plus dans la liste « À vous de répondre » ci-dessous.
async function LienDemandesAujourdhui() {
  const n = await nombreDemandesAConfirmer(base().db, new Date()).catch(() => null);
  return <LienDemandesAConfirmer n={n} />;
}

// --- Ce qui n'a pas pu être fait (REPRISES-API-1215) : prestataire en panne malgré les réessais, nombre d'essais et prochain essai ; dernier passage
// planifié en échec. Rien quand tout va bien ; lecture en échec : rien non plus (la barre d'état dit déjà une base illisible).
// Conversations Gmail en échec ou supprimées : nommées avec leur demande (« Elodie G. · Ouvrir la demande »), pour que l'équipe sache de qui il s'agit.
interface FilNomme { fil: string; dossier: number | null; nom: string }
async function filsNommes(fils: readonly string[]): Promise<FilNomme[]> {
  if (fils.length === 0) return [];
  const { db } = base();
  const l = await db.select({ fil: decisions.filId, id: decisions.id, dossier: decisions.dossierId }).from(decisions)
    .where(inArray(decisions.filId, [...fils])).orderBy(desc(decisions.id));
  const derniere = new Map<string, { id: number; dossier: number | null }>();
  for (const x of l) if (!derniere.has(x.fil)) derniere.set(x.fil, { id: x.id, dossier: x.dossier });
  const clientes = await clientesDesDecisions([...derniere.values()].map((d) => d.id)).catch(() => new Map());
  const noms = await nomsDesClientes(clientes).catch(() => null);
  return fils.map((fil) => {
    const d = derniere.get(fil);
    return { fil, dossier: d?.dossier ?? null, nom: d === undefined ? REPRISES.clienteInconnue : nomAffiche(noms, clientes.get(d.id)?.empreinte ?? null) };
  });
}
function ListeFilsNommes({ fils, attr }: { fils: FilNomme[]; attr: string }) {
  if (fils.length === 0) return null;
  return (
    <ul className="liste-simple aj-reprises-fils" data-reprise-fils={attr}>
      {fils.map((f) => (
        <li key={f.fil}>
          {f.nom}{f.dossier !== null && <> · <Link href={`/dossiers/${f.dossier}`}>{REPRISES.ouvrirDemande}</Link></>}
        </li>
      ))}
    </ul>
  );
}

async function BlocReprises() {
  const { db } = base();
  const maintenant = new Date();
  const [toutesOuvertes, abandonnes, dernier] = await Promise.all([
    lireReprisesOuvertes(db).catch(() => []),
    lireFilsAbandonnesRecents(db, new Date(maintenant.getTime() - 86_400_000)).catch(() => []),
    db.select({ debut: passages.debut, statut: passages.statut, erreur: passages.erreur }).from(passages).where(eq(passages.planifie, true))
      .orderBy(desc(passages.debut)).limit(1).catch(() => []),
  ]);
  // Un fil déjà reconnu supprimé n'est plus « en panne » : il n'est dit qu'une fois, avec les conversations supprimées.
  const supprimes = await filsAbandonnes(db, toutesOuvertes.filter((r) => r.source === 'gmail').map((r) => r.objet));
  const ouvertes = toutesOuvertes.filter((r) => !(r.source === 'gmail' && supprimes.has(r.objet)));
  const reprises = phrasesReprises(ouvertes, maintenant);
  const p = dernier[0]?.statut === 'echec' ? dernier[0] : null;
  const passage = phrasePassageEnEchec(p, prochainPassage(maintenant, new Date(0)), maintenant);
  const abandon = phraseAbandons(abandonnes.length);
  // EMAILS-AUTO-1222 : un e-mail automatique dont l'envoi a échoué n'est jamais renvoyé seul ; dit ici pendant 7 jours avec sa commande.
  const emails = await envoisEnEchec(db, new Date(maintenant.getTime() - 7 * 86_400_000)).catch(() => []);
  if (reprises.length === 0 && passage === null && abandon === null && emails.length === 0) return null;
  const filsEnEchec = ouvertes.filter((r) => r.source === 'gmail' && r.objet !== 'acces' && r.objet !== 'liste').map((r) => r.objet);
  const [nommesEchec, nommesSupprimes] = await Promise.all([filsNommes(filsEnEchec).catch(() => []), filsNommes(abandonnes).catch(() => [])]);
  return (
    <section className="section aj-reprises" aria-labelledby="titre-reprises" data-aujourdhui="reprises">
      <h2 id="titre-reprises" className="display-sm">Ce qui n’a pas pu être fait</h2>
      <ul className="liste-simple">
        {passage !== null && <li className="message-etat etat-attention" data-reprise="passage">{passage}</li>}
        {reprises.map((r) => (
          <li key={r.source} className="message-etat etat-attention" data-reprise={r.source}>
            <strong>{r.phrase}</strong> <span className="caption">{r.detail}</span>
            {r.source === 'gmail' && <ListeFilsNommes fils={nommesEchec} attr="echec" />}
          </li>
        ))}
        {emails.length > 0 && (
          <li className="message-etat etat-attention" data-reprise="emails">
            <strong>{REPRISES.emailsEnEchec(emails.length)}</strong>{' '}
            {emails.map((n, i) => <span key={n}>{i > 0 && ', '}<Link href={`/commandes/${encodeURIComponent(n)}`}>{n}</Link></span>)}
          </li>
        )}
        {abandon !== null && (
          <li className="caption" data-reprise="abandons">
            {abandon}
            <ListeFilsNommes fils={nommesSupprimes} attr="supprimes" />
          </li>
        )}
      </ul>
    </section>
  );
}

// --- Écran ---

function SqueletteListe() {
  return <Squelette lignes={3} hauteur={88} libelle={AUJOURDHUI.titreAVous} />;
}

// `reglages` (lot UI 8) : le bouton Réglages de l'écran, à droite du titre comme sur les autres écrans (.entete-reglages, reglages.css).
export function Aujourdhui({ role, prenom, maintenant, recents = false, reglages = null }: { role: Role; prenom: string | null; maintenant: Date; recents?: boolean; reglages?: ReactNode }) {
  return (
    <div className="aujourdhui">
      <div className="entete-reglages">
        <header className="aj-entete">
          <div className="aj-titre">
            <h1 className="display-md">{salutation(prenom)}</h1>
            <p className="aj-date"><time dateTime={maintenant.toISOString()}>{dateDuJour(maintenant)}</time></p>
          </div>
          {/* Passage forcé (PASSAGE-FORCE-1215) : relit Gmail, Futurlog et Shopify maintenant, avec l'écran de progression. */}
          <form action={toutActualiser} className="aj-actualiser">
            <BoutonAction className="bouton bouton-secondaire">Tout actualiser maintenant</BoutonAction>
          </form>
        </header>
        {reglages}
      </div>
      <Suspense fallback={<Squelette lignes={2} hauteur={20} libelle="État du service" />}>
        <PhraseDuJour />
      </Suspense>
      <Suspense fallback={<Squelette lignes={1} hauteur={150} libelle={SYNTHESE.chargement} />}>
        <BlocSynthese />
      </Suspense>

      <section className="section aj-a-vous" aria-labelledby="titre-a-vous">
        <h2 id="titre-a-vous" className="display-sm">{AUJOURDHUI.titreAVous}</h2>
        <Suspense fallback={null}>
          <LienGestesAujourdhui />
        </Suspense>
        <Suspense fallback={null}>
          <LienDemandesAujourdhui />
        </Suspense>
        <Suspense fallback={null}>
          <LienRemboursementsAujourdhui />
        </Suspense>
        <Suspense fallback={<SqueletteListe />}>
          <AVousDeRepondre role={role} recents={recents} />
        </Suspense>
      </section>

      <Suspense fallback={null}>
        <BlocReprises />
      </Suspense>

      <Suspense fallback={null}>
        <BlocAgent />
      </Suspense>

      <Suspense fallback={null}>
        <DepuisVingtQuatreHeures />
      </Suspense>
      <p className="aj-journal"><Link href="/journal" data-lien="journal">{AUJOURDHUI.voirJournal}</Link></p>

      <ul className="aj-reperes" aria-label={AUJOURDHUI.reperes}>
        <Suspense fallback={<li className="aj-repere"><span className="squelette aj-squelette-extrait" aria-hidden="true" /></li>}>
          <Ventes role={role} />
        </Suspense>
        <Suspense fallback={null}>
          <Colis role={role} />
        </Suspense>
      </ul>
    </div>
  );
}
