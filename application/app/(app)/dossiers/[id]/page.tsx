// Page d'une demande (lot U4, docs/ux-equipe.md §3.3 ; docs/design.md §7). Cette page lit tout une fois (base, réglages, rôle), lance les deux
// lectures en direct (Gmail, Shopify) sans les attendre, puis rend la vue de l'équipe (vue-equipe.tsx) pour tout le monde et, pour
// l'administration seulement, les Détails techniques (details-techniques.tsx). Le rôle est décidé ici, côté serveur : en rôle équipe, le bloc
// n'est pas rendu du tout (ni replié, ni caché), son HTML ne part pas.
// Pas de loading.tsx sur ce segment ni au-dessus (la liste a le sien dans le groupe (liste)) : un notFound() venu après le début du flux partirait
// avec un statut 200.
import { motifAExpliquer, phraseBlocage } from '../../../../lib/mots-bloquants.ts';
import { lireFilsGardes } from '../../../../../store/fils-gardes.ts';
import type { FilGarde } from '../../../../../store/fils-gardes.ts';
import { notFound } from 'next/navigation';
import { Suspense, cache } from 'react';
import type { ReactNode } from 'react';
import 'server-only';
import { auth } from '../../../../auth.ts';
import { base } from '../../../../lib/base.ts';
import { CartesService } from '../../../../components/carte-service.tsx';
import { carteVue, echantillonDe } from '../../../../lib/simulation-carte.ts';
import { suiviDesCartes } from '../../../../lib/suivi.ts';
import '../suivi.css';
import { exceptionsATraiter } from '../../../../lib/conversation.ts';
import { jetonDeclencheur } from '../../../../lib/declencheur.ts';
import { faitsDeLaDemande, marquesDesDecisions, traitementsDesDemandes } from '../../../../lib/demandes-base.ts';
import { filDejaLu, sujetAffiche } from '../../../../lib/demandes.ts';
import { empreintesDuClientShopify, identiteDuDossier } from '../../../../../store/identite.ts';
import { commandeParEmailDuDossier } from '../../../../../store/enquetes.ts';
import { COMMANDES_MAX, FILS_MAX, boiteSav, lireClientShopify, lireFils, marquerDemandeLue } from '../../../../lib/lecture-directe.ts';
import { avecGarde, cleClientDossier, sansAdresse } from '../../../../lib/lecture-gardee.ts';
import { roleCourant } from '../../../../lib/role.ts';
import { DEMANDE } from '../../../../lib/vocabulaire-equipe.ts';
import { reglagesEnvoiManuel } from '../../../../../store/db.ts';
import { lireRattachements } from '../../../../../store/dossiers.ts';
import { DOSSIER_MODELES_APP } from '../../../../lib/dossier-modeles.ts';
import { modelesDesCartes } from '../../../../lib/modeles-cartes.ts';
import { retourAvis } from '../../../../lib/simulation-carte.ts';
import { correctionVue } from '../../../../lib/correction-vue.ts';
import { cleDeCible, lireCartes, lireCorrections } from '../../../../../store/revue-simulations.ts';
import { lireCartesAVerifierGardees } from '../../../../lib/simule-base.ts';
import { etatsFuturlogDe, observationsSuivies } from '../../../../../store/etats-futurlog.ts';
import { retoursDesCommandes } from '../../../../../store/logistique.ts';
import { lireAlertes } from '../../../../../store/alertes-futurlog.ts';
import { alertesDeLaDemande } from '../../../../../core/alertes-futurlog.ts';
import type { RetourDeCommande } from '../../../../../store/logistique.ts';
import { etatsMain } from '../../../../../store/reglages.ts';
import { lireFaitsFreres, motifFreres } from '../../../../../store/relance-fil.ts';
import { STATUTS_MANUEL_BLOQUANT, decisions } from '../../../../../store/schema.ts';
import { clientParEmpreintes, dossier, estOuvert, lecteurSql } from '../../../../../store/vue-client.ts';
import { eq, inArray } from 'drizzle-orm';
import { Section } from '../../../../lib/affichage.tsx';
import { agentBoutiqueOuvert } from '../../../../components/agent-boutique.ts';
import { enqueteDeLaDemande } from '../../../../lib/enquete-equipe.ts';
import { lireEnqueteDemande } from '../../../../lib/enquete-lue.ts';
import { autresDemandes } from '../../../../lib/liaison-demande.ts';
import { AutresDemandes, Rattachements } from './autres-demandes.tsx';
import { relancer } from './commandes-relance.ts';
import { DetailsTechniques } from './details-techniques.tsx';
import { DemanderSurLaDemande, EnqueteBrute, EnqueteVerifiee } from './enquete-verifiee.tsx';
import { ReponseSimuleeLue, VueEquipe } from './vue-equipe.tsx';
import type { Bloquant, DonneesDemande } from './vue-equipe.tsx';
import { valeurFil } from '../../../../lib/demandes-base.ts';
import { FicheValidation } from '../../../../components/fiche-validation.tsx';
import type { OffreValidation, PropsFiche } from '../../../../components/fiche-validation.tsx';
import { quand } from '../../../../lib/demandes.ts';
import { marquesMarketing } from '../../../../lib/marketing.ts';
import { MarquesMarketing } from '../../../../components/marques-marketing.tsx';
import { valeurEmpreinte } from '../../../../lib/pieces-jointes.ts';
import { piecesProposees } from '../../../../lib/validation-dossier.ts';
import type { FilsAffiches, Lecture } from '../../../../lib/lecture-directe.ts';
import { reglagesAvantEcriture, reglagesOuverts } from '../../../../../store/db.ts';
import { FLUX_DU_TICKET, derniereDecisionDuFil, ficheDeDecision, validationsDuDossier } from '../../../../../store/validations.ts';
import { annulerValidation, relancerValidation, valider } from './commandes-validation.ts';
import { lireSousCategoriesDeDossiers } from '../../../../../store/sous-categories-lues.ts';
import { fichesDuDossier } from '../../../../../store/remboursements.ts';
import type { FicheLue } from '../../../../../store/remboursements.ts';
import { lienCommandeShopify } from '../../../../lib/business.ts';
import { REMBOURSEMENT } from '../../../../lib/vocabulaire-equipe.ts';
import { BlocRemboursementsDemande, FicheRemboursement } from '../../../../components/fiche-remboursement.tsx';
import { Rembourser, RembourserIci } from './rembourser.tsx';
import { avecAvis } from '../../../../lib/avis-des-fils.ts';
import { etiquettesDesDemandes } from '../../../../lib/etiquettes.ts';
import { reponsesDeRemboursement } from '../../../../lib/reponse-remboursement.ts';
import type { ReponseDeFiche } from '../../../../lib/reponse-remboursement.ts';
import { LitigeDemande } from './litige.tsx';
import { litigesDeLaDemande, tableLitigesPresente } from '../../../../../store/litiges.ts';
import { annulerValidationRemboursement, refuserRemboursement, remboursementFait, remboursementSansObjet, rembourserEtPrevenir, validerRemboursement } from '../../remboursements/commandes-remboursement.ts';
import type { SousCategorieLue } from '../../../../../store/sous-categories-lues.ts';
import { gestesDuDossier } from '../../../../../store/gestes.ts';
import type { GesteLu } from '../../../../../store/gestes.ts';
import { lireGestesAffiches, modesDesFiches, reglagesRenvoi, reponsesT53 } from '../../../../lib/gestes-page.ts';
import type { ModeDeFiche } from '../../../../lib/gestes-page.ts';
import type { ReponseRendue } from '../../../../lib/gestes-ecran.ts';
import type { GesteAffiche } from '../../../../lib/gestes-page.ts';
import { BlocGestesDemande, FicheGeste } from '../../../../components/fiche-geste.tsx';
import { AdresseRenvoi } from '../../../../components/adresse-renvoi.tsx';
import { RenvoyerArticles } from '../../../../components/renvoyer-articles.tsx';
import { brouillonsAffiches, commandesDuRenvoi } from '../../../../lib/renvoi-page.ts';
import { RENVOI } from '../../../../lib/vocabulaire-renvoi.ts';
import { GESTE } from '../../../../lib/vocabulaire-equipe.ts';
import { CONSTATS_RENVOI, RENVOI_LIGNES_MAX, RENVOI_QUANTITE_MAX } from '../../../../../core/gestes.ts';
import { numerosLivraisonAffichables } from '../../../../lib/livraison.ts';
import { chercherArticlesAction, confirmerAction, constaterAction, noterRenvoiMainAction, preparerRenvoiAction, refuserAction, sansObjetAction } from '../../remboursements/commandes-geste.ts';
import { after } from 'next/server';

export const dynamic = 'force-dynamic';

// Une lecture par requête : le titre de l'onglet et la page lisent les mêmes faits (cache de React, le temps du rendu).
const faitsLus = cache((id: number) => faitsDeLaDemande(base().db, id, new Date()));

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const brut = (await params).id;
  const faits = /^\d{1,9}$/.test(brut) ? await faitsLus(Number(brut)).catch(() => null) : null;
  const sujet = sujetAffiche(faits?.sujet ?? null);
  return { title: sujet === DEMANDE.sujetInconnu ? DEMANDE.ongletSansSujet : DEMANDE.ongletNavigateur(sujet.toLocaleLowerCase('fr-FR')) };
}

// « Relancer le flux » (lot L7a), dans les Détails techniques (administration) : le service redécide ce fil dans le mode en vigueur, après correction
// de la cause (modèle, état, réglage). Contrôles refaits côté serveur et par le passage. Ses textes restent ici (lib/relance-fil.spec.ts).
const RELANCE: Record<string, string> = {
  accepte: 'Flux relancé : GitHub a accepté le passage de ce fil. Il attend la fin d\'un passage en cours (10 minutes au plus), puis décide le fil. Si aucune décision n\'apparaît dans la chronologie, voir la page Passages et l\'onglet Actions.',
  ambigu: 'Issue inconnue : GitHub n\'a pas répondu à temps. Vérifier l\'onglet Actions avant de relancer.',
};

function Relancer({ dossierId, fils, retour }: { dossierId: number; fils: string[]; retour: string | null }) {
  if (fils.length === 0) return null;
  const jeton = jetonDeclencheur(process.env) !== null;
  const raison = !jeton ? 'Indisponible : le serveur n\'a pas de jeton de déclenchement (GITHUB_JETON_DECLENCHEUR).' : null;
  const retourTexte = retour === null ? null : Object.hasOwn(RELANCE, retour) ? RELANCE[retour]! : `Relance refusée par GitHub (${retour.replace(/^refus_/, '')}).`;
  return (
    <Section titre="Relancer le flux" id="titre-relance" action={<span className="secondaire">mode en vigueur</span>}>
      {retourTexte !== null && <p className={`message-etat ${retour === 'accepte' ? 'etat-envoi' : 'etat-attention'}`} role="status">{retourTexte}</p>}
      <form action={relancer} className="formulaire carte" data-relance={raison === null ? 'actif' : 'desactive'}>
        <input type="hidden" name="dossier" value={dossierId} />
        <fieldset className="rg-fieldset" disabled={raison !== null}>
          {fils.length === 1 ? <input type="hidden" name="fil" value={fils[0]} /> : (
            <label className="champ-etiquete"><span className="caption-mono secondaire">Fil</span>
              <select name="fil" className="champ" required>{fils.map((f) => <option key={f} value={f}>{f}</option>)}</select>
            </label>
          )}
          <p className="secondaire marge-nulle">Refusé si une réponse est en cours, d&apos;issue incertaine ou déjà partie après le dernier message de la cliente.</p>
          <label className="rg-case">
            <input type="checkbox" name="confirme" value="oui" required />
            <span>Je confirme : le service redécide ce fil maintenant, dans le mode en vigueur ; en envoi, un ticket Futurlog peut être ouvert tout de suite, l&apos;e-mail part au passage suivant</span>
          </label>
          <button type="submit" className="bouton bouton-secondaire">Relancer le flux</button>
        </fieldset>
        {raison !== null && <p className="secondaire marge-nulle" role="note">{raison}</p>}
      </form>
    </Section>
  );
}

// Fiche de validation (migration 0038) : les pièces viennent de la lecture de Gmail déjà lancée par la page, attendue ici sous Suspense.
async function FicheValidationLue({ p, lecture, filId, boite }: { p: PropsFiche; lecture: Promise<Lecture<FilsAffiches>> | null; filId: string | null; boite: string | null }) {
  if (p.offre === null || filId === null || lecture === null) return <FicheValidation {...p} />;
  const l = await lecture.catch(() => null);
  const fil = l?.etat === 'ok' ? l.valeur.fils.find((f) => f.id === filId) ?? null : null;
  return <FicheValidation {...p} proposees={fil === null ? null : piecesProposees(fil.messages, boite)} />;
}

// Fiches de feu vert du remboursement de la demande (H9, tranche 5) : réelles avec leurs gestes, d'essai sans geste. Lecture en échec : dite, jamais une 500
// (components/fiche-remboursement.tsx BlocRemboursementsDemande).
function Remboursements({ fiches, dossierId, retour, maintenant, moi, admin, t53, modes, reponses }: { fiches: FicheLue[] | null; reponses: Map<number, ReponseDeFiche>; dossierId: number; retour: string | null; maintenant: Date; moi: string; admin: boolean; t53: Map<number, ReponseRendue>; modes: Map<number, ModeDeFiche> }) {
  const handle = process.env.SHOPIFY_STORE_HANDLE ?? '';
  return (
    <BlocRemboursementsDemande fiches={fiches} retour={retour} fiche={(f) => (
      <li key={f.id}>
        <FicheRemboursement f={f} lienShopify={lienCommandeShopify(handle, f.commande)} retour={`/dossiers/${dossierId}`}
          quand={(d) => quand(d, maintenant)} actions={{ valider: validerRemboursement, refuser: refuserRemboursement, faite: remboursementFait, annuler: annulerValidationRemboursement, sansObjet: remboursementSansObjet }} moi={moi} admin={admin} formulaire={f.regle === 'sans_regle' && f.etat === 'a_valider' && !f.simulee ? <RembourserIci dossierId={dossierId} commande={f.commande} direct={{ action: rembourserEtPrevenir, retour: `/dossiers/${dossierId}`, reponse: reponses.get(f.id)?.proposee ?? null }} /> : null} reponse={reponses.get(f.id) ?? null} reponseApres={t53.get(f.id) ?? null} mode={modes.get(f.id)?.mode ?? 'personne'} rendue={modes.get(f.id)?.detail ?? null} plafondNonFixe={modes.get(f.id)?.plafondNonFixe ?? false} />
      </li>
    )} />
  );
}

// Actions préparées par le service pour cette demande (H12 b, lot F) : réelles avec leurs clics, d'essai sans clic. Lecture en échec : dite
// (components/fiche-geste.tsx BlocGestesDemande). Même fiche et mêmes actions que la page « À confirmer ».
function Actions({ gestes, dossierId, retour, maintenant, renvoi }: { gestes: GesteAffiche[] | null; dossierId: number; retour: string | null; maintenant: Date; renvoi: ReactNode }) {
  const handle = process.env.SHOPIFY_STORE_HANDLE ?? '';
  const parId = new Map((gestes ?? []).map((x) => [x.g.id, x]));
  return (
    <>
    <BlocGestesDemande gestes={gestes === null ? null : gestes.map((x) => x.g)} retour={retour} fiche={(g: GesteLu) => {
      const a = parId.get(g.id)!;
      return (
        <li key={g.id}>
          <FicheGeste g={g} clic={a.clic} reponse={a.reponse} suiteAnnulation={a.suiteAnnulation} lienShopify={lienCommandeShopify(handle, g.commande)} retour={`/dossiers/${dossierId}`}
            quand={(d) => quand(d, maintenant)} actions={{ confirmer: confirmerAction, refuser: refuserAction, sansObjet: sansObjetAction, constater: constaterAction, noterRenvoi: noterRenvoiMainAction }}
            adresseRenvoi={g.type === 'renvoi' && !g.simule ? <Suspense fallback={<p className="secondaire marge-nulle" role="status">{RENVOI.lecture}</p>}><AdresseRenvoi fiche={g} /></Suspense> : null} />
        </li>
      );
    }} />
    {renvoi}
    </>
  );
}

// « Renvoyer des articles » (RENVOI-ARTICLES-1228) : commandes citées par la demande, lues dans Shopify sous Suspense ; dessiné seulement si le renvoi n'est pas
// coupé. L'adresse n'est montrée que pour une commande de la cliente (même règle que « Livraison et suivi »).
async function Renvoi({ dossierId, reglages, numeros, shopify, retrouvee, maintenant }: {
  dossierId: number; reglages: { position: 'confirme' | 'auto'; perte: boolean }; numeros: string[]; shopify: DonneesDemande['shopify']; retrouvee: DonneesDemande['verifiees']['retrouvee']; maintenant: Date;
}) {
  const s = await shopify?.catch(() => null) ?? null;
  const montrables = s?.etat === 'ok' ? numerosLivraisonAffichables(numeros, s.valeur.fiches, retrouvee) : null;
  const [commandes, brouillons] = await Promise.all([commandesDuRenvoi(numeros, montrables), brouillonsAffiches(base().db, dossierId, (d) => quand(d, maintenant))]);
  return <RenvoyerArticles dossierId={dossierId} constats={CONSTATS_RENVOI.filter((c) => c !== 'perte_confirmee' || reglages.perte)} suite={GESTE.renvoi.ensuite[reglages.position]}
    bornes={{ lignes: RENVOI_LIGNES_MAX, quantite: RENVOI_QUANTITE_MAX }} commandes={commandes} brouillons={brouillons} action={preparerRenvoiAction} chercher={chercherArticlesAction} />;
}

const COMMANDES_RETROUVEES_AFFICHEES = 2; // commandes retrouvées lues pour « Ce que j'ai vérifié » (les plus récentes)

export default async function Demande({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const brut = (await params).id;
  if (!/^\d{1,9}$/.test(brut)) notFound();
  const { db } = base();
  const maintenant = new Date();
  // Réglage illisible (écriture hors de l'application) : l'envoi est fermé et la demande reste lisible ; jamais une erreur 500 sur toutes les pages.
  const lireReglages = reglagesEnvoiManuel(db).then((r) => ({ ...r, illisible: false }), () => ({ arret: false, actif: false, illisible: true }));
  const [vue, reglages, recherche, role, faits] = await Promise.all([
    dossier(lecteurSql(db), Number(brut)), lireReglages, searchParams, roleCourant(), faitsLus(Number(brut)),
  ]);
  if (vue === null || faits === null) notFound();
  const { dossier: d, fils, chronologie } = vue;
  // Lectures en direct lancées ici, attendues sous Suspense : la page de la base s'affiche sans les attendre.
  const lecture = fils.length === 0 ? null : lireFils(process.env, fils, { garde: { db, differer: after } }).then((l) => avecAvis(db, l));
  // Réunion du 21/12 : ouvrir la demande la marque lue dans Gmail (après la réponse, une fois les fils relus et gardés ; jamais bloquant).
  if (fils.length > 0) after(async () => { await lecture?.catch(() => null); await marquerDemandeLue(process.env, db, fils); });
  // Lectures de la base qui ne dépendent pas les unes des autres : lancées toutes ici, ensemble (elles se faisaient une à une, une quinzaine
  // d'allers-retours à la file). Chacune garde son repli ; celles sans repli sont marquées lues pour ne jamais lever hors de leur `await`.
  const filsReponse = fils.slice(0, FILS_MAX);
  const lancee = <T,>(p: Promise<T>): Promise<T> => { p.catch(() => undefined); return p; };
  const pIdentite = identiteDuDossier(db, d.id).catch(() => null);
  const pParEmail = d.commandes.length === 0 ? commandeParEmailDuDossier(db, d.id).catch(() => null) : Promise.resolve(null);
  const pRattachements = lireRattachements(db, d.id).catch(() => ({ suiteDe: null, reprisesDans: [] as number[] }));
  const pSousCategorie = lireSousCategoriesDeDossiers(db, [d.id]).catch(() => new Map<number, SousCategorieLue>());
  const pTraitement = traitementsDesDemandes(db, [d.id]).catch(() => new Map());
  const pActions = db.select({ id: decisions.id, actions: decisions.actions }).from(decisions).where(eq(decisions.dossierId, d.id)).catch(() => []);
  const pEtiquettes = etiquettesDesDemandes(db, [{ id: d.id, sujet: faits.sujet }], boiteSav(process.env));
  const pSession = lancee(auth());
  const pLues = lireCartes(db, fils).catch(() => []);
  const pEchantillon = lireCartesAVerifierGardees(db, new Date()).catch(() => []);
  const pFiches = fichesDuDossier(db, d.id).catch(() => null);
  // Litiges Futurlog notés (LITIGES-FUTURLOG-1222) : table absente ou lecture en échec, le bloc ne s'affiche pas.
  const pLitiges = tableLitigesPresente(db).then((ok) => (ok ? litigesDeLaDemande(db, d.id, d.commandes) : null)).catch(() => null);
  const pGestes = gestesDuDossier(db, d.id).then((l) => lireGestesAffiches(db, l)).catch(() => null);
  const pRenvoi = lancee(reglagesRenvoi(db));
  const pValidations = validationsDuDossier(db, d.id).catch(() => []);
  const pOffres = lancee(Promise.all(filsReponse.map(async (f) => ({ f, o: ficheDeDecision(await derniereDecisionDuFil(db, d.id, f).catch(() => null)) }))));
  const pEnvoiF2 = reglagesAvantEcriture(db, FLUX_DU_TICKET.F2).then(reglagesOuverts, () => false);
  const pEnvoiF3 = reglagesAvantEcriture(db, FLUX_DU_TICKET.F3).then(reglagesOuverts, () => false);
  // Lot « identité de la cliente » : sans n° cité, les commandes retrouvées par le passage (adresse, ou nom à confirmer) tiennent lieu de n° :
  // mêmes lectures Shopify et Futurlog, et « Ce que j'ai vérifié » dit comment elles ont été retrouvées.
  const identite = await pIdentite;
  // Ses autres demandes, ouvertes d'abord : celles du même demandeur et celles de ses autres adresses rattachées au même client Shopify
  // (store/identite.ts empreintesDuClientShopify). Lecture de la base seule ; en échec, la page se lit sans elles.
  const empreintes = d.client === null ? [] : [...new Set([d.client, ...(identite?.clientShopifyId ? await empreintesDuClientShopify(db, identite.clientShopifyId).catch(() => []) : [])])];
  const autres = empreintes.length === 0 ? [] : autresDemandes(await clientParEmpreintes(lecteurSql(db), empreintes).catch(() => []), d.id, (x) => estOuvert(x, maintenant));
  // RATTACHEMENT-TARDIF-LECTURE : la demande close reprise, et celles qui reprennent celle-ci ; en échec, la page se lit sans eux.
  const rattachements = await pRattachements;
  const lies = rattachements.suiteDe !== null || rattachements.reprisesDans.length > 0;
  const parIdentite = d.commandes.length === 0 && identite !== null ? identite.commandes.slice(0, COMMANDES_RETROUVEES_AFFICHEES) : [];
  // ENQUETE-COMMANDE-EMAIL-1219 : sans n° cité ni commande retrouvée au passage, celle que l'enquête a retrouvée par l'adresse e-mail (une seule).
  const parEmail = parIdentite.length === 0 ? await pParEmail : null;
  const retrouvees = parEmail === null ? parIdentite : [parEmail];
  const numeros = retrouvees.length > 0 ? retrouvees : d.commandes.slice(0, COMMANDES_MAX);
  const shopify = d.client === null || numeros.length === 0 ? null
    : avecGarde({ db, differer: after }, cleClientDossier(d.id), () => lireClientShopify(process.env, d.client!, numeros, maintenant), sansAdresse);
  const [mains, aTraiter, futurlog, observations, faitsParFil, enqueteLue, agentActif, marques, retours, alertesLues] = await Promise.all([
    etatsMain(db, fils),
    // Toutes les exceptions du jour de la demande sans suite, avec leur marque « C'est réglé » (une par décision), lues en une requête.
    (async () => {
      const a = exceptionsATraiter(chronologie);
      const marques = await marquesDesDecisions(db, a.map((x) => x.id));
      return a.map((x) => ({ ...x, marque: marques.get(x.id) ?? null }));
    })(),
    etatsFuturlogDe(db, numeros),
    observationsSuivies(db, numeros),
    // Lot L12 : la même lecture que le refus du serveur (preparerEnvoiManuel), fil par fil ; contre-revue L14 : et les dossiers qui portent un envoi
    // `ambigu` lié (autres que celui-ci), nommés dans les Détails techniques avec un lien vers leur fiche, où se fait la levée.
    Promise.all(filsReponse.map(async (f) => ({ f, faits: await lireFaitsFreres(db, f, d.id, null) }))),
    // Lot D1 : l'enquête du passage (interrupteur, dernière version, dernière décision) ; une lecture en échec ne montre rien, jamais une 500.
    lireEnqueteDemande(db, d.id, maintenant).catch(() => null),
    // Lot D1 : « Demander sur cette demande », même réglage `agent_actif` que la barre du haut (lecture en échec : coupé).
    agentBoutiqueOuvert(),
    // Lot M3 : la cliente a répondu à un e-mail marketing dans un fil de la demande (module coupé ou lecture en échec : aucune marque).
    marquesMarketing({ filIds: fils }),
    // RETOURS-FICHE-1202 : retours gardés des commandes citées, par le seul n° de commande ; lecture en panne : la page sans ce bloc.
    retoursDesCommandes(db, numeros).catch(() => new Map<string, RetourDeCommande[]>()),
    // ALERTES-FUTURLOG-1224 : lecture en panne, la page sans ce bloc.
    lireAlertes(db).catch(() => null),
  ]);
  // Avec un n° de commande, les lignes par commande suivent le bloc : leurs faits n'y sont pas redits.
  const enquete = enqueteDeLaDemande(enqueteLue, numeros.length > 0);
  const bloques = new Map<string, Bloquant>();
  for (const e of chronologie) {
    if (e.genre === 'envoi_manuel' && (STATUTS_MANUEL_BLOQUANT as readonly string[]).includes(e.statut)) bloques.set(e.filId, { id: e.id, statut: e.statut });
  }
  const autresFils = new Set(faitsParFil.filter((x) => motifFreres(x.faits, 'manuel') !== null).map((x) => x.f));
  const ambigus = [...new Set(faitsParFil.flatMap((x) => x.faits.ambigus))].filter((id) => id !== d.id).sort((a, b) => a - b);
  // Détail de « Autre » : la ligne de la dernière décision du routeur du dossier qui en porte une, sinon le motif de la dernière (même lecture que la liste :
// lireSousCategoriesDeDossiers). Lecture en échec : le sujet seul.
  const sousCategorie = (await pSousCategorie).get(d.id) ?? null;
  // Journal « Ce que le service a fait » : codes d'action des décisions et ce que le routeur aurait fait avant la réponse de l'équipe (lecture en échec : le journal sans ces lignes).
  const traitement = (await pTraitement).get(d.id);
  const actionsDesDecisions = new Map<number, readonly string[]>(
    (await pActions).map((l) => [l.id, l.actions]),
  );
  // Cartes « Le service aurait… » : lecture de la base seule, jamais de Gmail ; en échec, la page se lit sans elles. Chaque modèle utilisé est relu
  // (version active de la base, sinon fichier) : un modèle illisible dit qu'il l'est, jamais un texte supposé.
  const adresse = (await pSession)?.user?.email?.trim().toLowerCase() ?? '';
  const lues = await pLues;
  // T10 à T12 compris (lus depuis templates/) : le même chargeur que son spec (lib/modeles-cartes.ts).
  const modeles = await modelesDesCartes(db, lues, DOSSIER_MODELES_APP);
  // Décisions réelles du dossier, pour la nuance « répondu avant ma lecture » de chaque carte (une simulation n'a jamais lu le fil à sa place).
  const decisionsLues = lues.flatMap((x) => (x.cible.genre === 'decision' ? [{ id: x.cible.id, le: x.le, filId: x.filId, motif: x.motif, messageGmail: x.messageGmail }] : []));
  // Lot L3 : « Ce qui manque pour qu'il réponde seul » et « Voir la réponse que le service aurait écrite » ne s'affichent que sur la carte la plus récente,
  // et seulement si CETTE carte est une demande laissée : la raison est la sienne (son motif, son fil), jamais celle d'une autre conversation de la demande.
  // Étapes de l'échantillon de la semaine (même source que le filtre « À vérifier ») : marquées tant qu'aucun avis n'est donné ; lecture en échec : aucune marque.
  const echantillon = echantillonDe(await pEchantillon);
  // Lot S1 : verdict de chaque étape de la frise, par la même règle que la liste du Suivi du service (lib/suivi.ts).
  const suivis = suiviDesCartes(lues);
  // Lot S2 : correction et exemple de la personne connectée sur chaque étape (relus après rechargement) ; lecture en échec : la carte sans eux.
  const corrections = await lireCorrections(db, lues.map((c) => c.cible)).catch(() => new Map());
  // Mots qui ont bloqué (question de précision, familles du §2.1, signaux de R8) : relus sur les messages gardés en base (jamais Gmail ici) ; lecture en échec : la phrase le dit.
  const aExpliquer = lues.filter((c) => motifAExpliquer(c.motif));
  const gardesPourMots = aExpliquer.length === 0 ? new Map<string, FilGarde>() : await lireFilsGardes(db, aExpliquer.map((c) => c.filId)).catch(() => new Map<string, FilGarde>());
  const cartes = lues.map((c, i) => {
    const dejaLu = filDejaLu({ id: c.cible.genre === 'decision' ? c.cible.id : -1, le: c.le, filId: c.filId }, decisionsLues);
    const precis = phraseBlocage(c, gardesPourMots.get(c.filId)?.fil, process.env.SAV_MAILBOX ?? '');
    const v = { ...carteVue(c, modeles, adresse, dejaLu, echantillon, precis), suivi: suivis[i]!, correction: correctionVue(corrections.get(cleDeCible(c.cible)), adresse) };
    return i === lues.length - 1 ? v : { ...v, manque: null };
  });
  const laisseeParLaCarte = cartes.length > 0 && cartes[cartes.length - 1]!.manque !== null;
  const avisRetour = retourAvis(recherche);
  const cartesParReponse = new Map(lues.flatMap((c) => (c.cible.genre === 'simulation' && c.reponseEquipeGmailId !== null ? [[c.reponseEquipeGmailId, `simulation-${c.cible.id}`] as const] : [])));
  // Fiche de validation : ouverte par la dernière décision du routeur d'un fil (pièces rattachées, flux_3 ou flux_4) ; lectures en échec : pas de fiche.
  const fichesRemboursement = await pFiches;
  const litigesNotes = await pLitiges;
  const [gestesDemande, renvoi] = await Promise.all([pGestes, pRenvoi]);
  const modes = fichesRemboursement === null ? new Map<number, ModeDeFiche>() : await modesDesFiches(db, fichesRemboursement);
  const t53 = fichesRemboursement === null ? new Map<number, ReponseRendue>() : await reponsesT53(db, fichesRemboursement, modes).catch(() => new Map<number, ReponseRendue>());
  const reponses = fichesRemboursement === null ? new Map<number, ReponseDeFiche>() : await reponsesDeRemboursement(db, fichesRemboursement, boiteSav(process.env), new Set(t53.keys())).catch(() => new Map<number, ReponseDeFiche>());
  const [validations, offres, envoiF2, envoiF3] = await Promise.all([pValidations, pOffres, pEnvoiF2, pEnvoiF3]);
  const offre = offres.find((x) => x.o !== null) ?? null;
  const enAttente = validations.find((v) => v.statut === 'validee' && v.ticket === null) ?? null;
  const ficheProps: PropsFiche = {
    dossierId: d.id,
    offre: offre === null || offre.o === null ? null : { fil: valeurFil(offre.f), code: offre.o.code, vu: valeurEmpreinte(offre.o.messageVu), commande: offre.o.commande } satisfies OffreValidation,
    proposees: null, validations, filValidation: enAttente === null ? null : valeurFil(enAttente.filId),
    envoiOuvert: { F2: envoiF2, F3: envoiF3 }, priseEnMain: offre !== null && mains.some((m) => m.filId === offre.f && m.etat === 'HUMAIN'),
    lancement: jetonDeclencheur(process.env) !== null,
    retour: typeof recherche.validation === 'string' ? recherche.validation : null, champ: typeof recherche.champ === 'string' ? recherche.champ : null,
    quand: (le) => quand(le, maintenant), valider, relancer: relancerValidation, annuler: annulerValidation,
  };
  const x: DonneesDemande = {
    d, cartesParReponse, fils: filsReponse, chronologie, groupe: faits.groupe, recuLe: faits.recuLe, recuSource: faits.recuSource, actionsDesDecisions, ombre: traitement?.ombre ?? null, reponseGmailLe: faits.reponseGmailLe, clienteAttend: faits.clienteAttend, clienteApresHumain: faits.clienteApresHumain, sujet: faits.sujet, etiquettes: (await pEtiquettes).get(d.id) ?? [], sousCategorie, reglages, jeton: jetonDeclencheur(process.env) !== null, mains, aTraiter,
    bloques, autresFils, lecture,
    incertainAutreFil: faitsParFil.some((x) => motifFreres(x.faits, 'manuel') === 'reponse_en_cours_autre_fil' && (x.faits.autos.includes('ambigu') || x.faits.manuels.includes('ambigu'))), boite: boiteSav(process.env)?.toLowerCase() ?? null, shopify,
    verifiees: {
      numeros, futurlog: futurlog.lignes, observations, retrouvee: parEmail !== null ? 'adresse' : parIdentite.length > 0 || identite?.retrouvePar === 'commande' ? identite!.retrouvePar : null,
      tickets: chronologie.flatMap((e) => (e.genre === 'ticket' ? [{ commande: e.commande, statut: e.statut, le: e.le }] : [])),
    },
    identiteId: identite?.clientShopifyId ?? null,
    retours,
    alertes: alertesLues === null ? [] : alertesDeLaDemande(numeros, alertesLues.alertes, alertesLues.enErreur,
      futurlog.lignes.map((l) => ({ commande: l.commande, codes: l.expeditions.map((e) => e.codeEtat), ...(l.renvoi === undefined ? {} : { renvoi: l.renvoi }) }))),
    recherche, maintenant,
  };
  const { position: positionRenvoi, perte } = renvoi ?? { position: null, perte: false };
  // La commande de la demande d'abord : c'est elle qui est choisie au départ.
  const commandesRenvoi = [...new Set([...(d.commande === null ? [] : [d.commande]), ...d.commandes])].filter((n) => /^#\d{4,7}$/.test(n)).slice(0, COMMANDES_MAX);
  const blocRenvoi = positionRenvoi !== 'confirme' && positionRenvoi !== 'auto' ? null : (
    <Suspense fallback={<section className="section"><h2 className="display-sm">{RENVOI.titre}</h2><p className="secondaire" role="status">{RENVOI.lecture}</p></section>}>
      <Renvoi dossierId={d.id} reglages={{ position: positionRenvoi, perte }} numeros={commandesRenvoi} shopify={shopify} retrouvee={x.verifiees.retrouvee} maintenant={maintenant} />
    </Suspense>
  );
  return (
    <>
      <VueEquipe
        x={x}
        enquete={enquete === null ? null : <EnqueteVerifiee e={enquete} />} enqueteEnMots={enquete}
        demander={agentActif ? <DemanderSurLaDemande dossierId={d.id} /> : null}
        marketing={<MarquesMarketing marques={marques} admin={role === 'admin'} quand={(le) => quand(le, maintenant)} />}
        autres={autres.length === 0 && !lies ? null : <><Rattachements {...rattachements} />{autres.length > 0 && <AutresDemandes demandes={autres} maintenant={maintenant} />}</>}
        remboursement={<><Actions gestes={gestesDemande} dossierId={d.id} retour={typeof recherche.action === 'string' ? recherche.action : null} maintenant={maintenant} renvoi={blocRenvoi} /><div className="dm-gestes-rares"><Rembourser dossierId={d.id} commandes={d.commandes} retour={typeof recherche.rembourser === 'string' ? recherche.rembourser : null} /><LitigeDemande dossierId={d.id} commandes={d.commandes} litiges={litigesNotes} retour={typeof recherche.litige === 'string' ? recherche.litige : null} /></div><Remboursements fiches={fichesRemboursement} dossierId={d.id} retour={typeof recherche.remboursement === 'string' ? recherche.remboursement : null} maintenant={maintenant} moi={adresse} admin={role === 'admin'} t53={t53} reponses={reponses} modes={modes} /></>}
        validation={<Suspense fallback={<FicheValidation {...ficheProps} offre={null} />}><FicheValidationLue p={ficheProps} lecture={lecture} filId={offre?.f ?? null} boite={boiteSav(process.env)?.toLowerCase() ?? null} /></Suspense>}
        service={<CartesService cartes={cartes} dossierId={d.id} maintenant={maintenant} retour={avisRetour}
          reponseSimulee={laisseeParLaCarte && lues.length > 0 && fils.length > 0 ? <Suspense fallback={null}><ReponseSimuleeLue x={x} fil={valeurFil(lues[lues.length - 1]!.filId)} /></Suspense> : null} />}
      />
      {role === 'admin' && (
        <DetailsTechniques
          x={x} role={role} mains={mains} ambigus={ambigus}
          relance={<Relancer dossierId={d.id} fils={fils} retour={typeof recherche.relance === 'string' ? recherche.relance : null} />}
          enquete={<EnqueteBrute lecture={enqueteLue} />}
        />
      )}
    </>
  );
}
