// Fiche d'une action préparée par le service (H12 b, lot F : annulation, changement d'adresse, renvoi ; store/gestes.ts, conception `h12/ecritures.md`
// §9). Composant pur, rendu par ses tests sans la page : la page (« À confirmer » ou page d'une demande) lit la fiche, la règle du clic
// (lib/gestes-ecran.ts clicPermis, la même que l'action serveur) et la réponse rendue, puis passe les actions (app/(app)/remboursements/commandes-geste.ts).
// Une fiche se lit d'un coup d'œil : la commande et l'action en titre, l'état, pourquoi, ce que le service va faire, la réponse prête (repliée), puis
// UN bouton principal ; refuser et « Plus lieu d'être » sont repliés. Clic impossible (réglage coupé, pause, envois coupés, action pas encore sûre) :
// aucun bouton principal, une phrase dit pourquoi. Aucun bouton n'appelle Shopify ni Futurlog : le service s'en occupe après le clic. Une fiche
// d'essai se lit sans aucun clic. Jamais « geste », « ticket » ni un code : vocabulaire de lib/vocabulaire-equipe.ts GESTE.
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Marqueur } from '../lib/affichage.tsx';
import type { Famille } from '../lib/affichage.tsx';
import { GESTE } from '../lib/vocabulaire-equipe.ts';
import type { ClicPermis, ReponseRendue, SuiteAnnulation } from '../lib/gestes-ecran.ts';
import { BoutonAction, MessageFocalise } from './conversation-client.tsx';
import { GesteReplie } from './fiche-remboursement.tsx';
import { MOTIF_REFUS_MAX, MOTIF_REFUS_MIN } from '../../core/remboursement.ts';
import { ETAPES_REPRENABLES, RENVOI_LIGNES_MAX, RENVOI_QUANTITE_MAX } from '../../core/gestes.ts';
import type { EtatGeste, VoieGeste } from '../../core/gestes.ts';
import type { GesteLu } from '../../store/gestes.ts';

type Action = (donnees: FormData) => void | Promise<void>;
// `noterRenvoi` (H13, fin) : n° d'un renvoi créé à la main dans Shopify (étape `renvoi_shopify_main`) ; absente, le champ n'est pas dessiné.
export interface ActionsGeste { confirmer: Action; refuser: Action; sansObjet: Action; constater: Action; noterRenvoi?: Action }

const FAMILLE: Record<EtatGeste, Famille> = {
  a_confirmer: 'etat-attention', confirme: 'etat-brouillon', attente_futurlog: 'etat-brouillon', fait: 'etat-envoi', trop_tard: 'etat-attention',
  refuse: 'etat-ombre', sans_objet: 'etat-clos', echec: 'etat-echec', ambigu: 'etat-echec',
};

// Retours de `?action=` : liste fermée ; un code inconnu dit seulement que le clic n'a pas abouti.
export const retourGeste = (code: string | null): { texte: string; erreur: boolean } | null =>
  code === null || code === '' ? null : Object.hasOwn(GESTE.retours, code) ? GESTE.retours[code as keyof typeof GESTE.retours] : GESTE.retourInconnu;

export function MessageRetourGeste({ code }: { code: string | null }) {
  const r = retourGeste(code);
  if (r === null) return null;
  return (
    <MessageFocalise className={`message-etat ${r.erreur ? 'etat-attention' : 'etat-envoi'}`}
      attributs={{ 'data-retour-geste': code !== null && Object.hasOwn(GESTE.retours, code) ? code : 'inconnu' }}>{r.texte}</MessageFocalise>
  );
}

export interface PropsFicheGeste {
  g: GesteLu;
  // Règle du clic qui fait avancer la fiche (confirmer, ou « Futurlog a fait ») ; pour une fiche confirmée ou un constat posé, porte à l'affichage
  // (lib/gestes-ecran.ts porteEnCours) ; null : aucun clic de ce genre.
  clic: ClicPermis | null;
  reponse: ReponseRendue | null; // réponse à la cliente que ce clic fera partir
  lienShopify: string | null;
  retour: string;
  quand: (d: Date) => string;
  actions: ActionsGeste;
  lienDemande?: boolean;
  // Revue H13 (M12) : suite d'une annulation selon les réglages lus par la page (lib/gestes-ecran.ts suiteAnnulation) ; absente : texte prudent.
  suiteAnnulation?: SuiteAnnulation | null;
}

// « Ce que je vais faire » : une annulation suit les réglages (qui annule dans Shopify, qui rembourse) ; sans réglages lus, le texte ne promet rien.
export function etapesDe(voie: VoieGeste, suite: SuiteAnnulation | null | undefined): readonly string[] {
  if (voie !== 'ticket_f6' || suite === null || suite === undefined) return GESTE.etapes[voie];
  return [...GESTE.etapes.ticket_f6.slice(0, 3), GESTE.etapesAnnulation.annulation[suite.annulation], GESTE.etapesAnnulation.remboursement[suite.remboursement]];
}

function Reponse({ r, id }: { r: ReponseRendue; id: number }) {
  return (
    <details className="dm-details" data-reponse-geste={r.etat}>
      <summary className="dm-details-resume">{GESTE.reponsePrete} : {GESTE.voirReponse.toLocaleLowerCase('fr-FR')}</summary>
      <div className="pile">
        <p className="caption secondaire marge-nulle">{GESTE.partira[r.quand]}</p>
        {r.etat === 'ok'
          ? <><pre className="dm-rendu" id={`reponse-geste-${id}`}>{r.texte}</pre><p className="caption secondaire marge-nulle">{GESTE.prenomNote}</p></>
          : <p className="marge-nulle" data-reponse-manque>{r.etat === 'transporteur' ? GESTE.transporteurInconnu : GESTE.reponseIllisible}</p>}
      </div>
    </details>
  );
}

export function FicheGeste({ g, clic, reponse, lienShopify, retour, quand, actions, lienDemande = false, suiteAnnulation }: PropsFicheGeste) {
  const idTitre = `titre-geste-${g.id}`;
  const type = GESTE.type[g.type];
  return (
    <article className="carte dm-fiche" aria-labelledby={idTitre} data-fiche-geste={g.id} data-etat={g.etat} data-type={g.type} data-essai={g.simule ? '' : undefined}>
      <div className="dm-entete-gestes">
        <h3 id={idTitre} className="display-sm marge-nulle">{GESTE.titre(g.commande, type)}</h3>
        <Marqueur famille={g.simule ? 'etat-ombre' : FAMILLE[g.etat]}>{g.simule ? GESTE.essai : GESTE.etat[g.etat]}</Marqueur>
      </div>
      <p className="marge-nulle" data-pourquoi>{GESTE.pourquoi[g.type]} {GESTE.situation[g.voie](quand(g.creeLe))}</p>
      {lienDemande && <Link href={`/dossiers/${g.dossierId}`} className="caption">{GESTE.voirDemande}</Link>}
      {g.simule
        ? <p className="caption secondaire marge-nulle">{GESTE.aideEssais}</p>
        : <Suite g={g} clic={clic} reponse={reponse} lienShopify={lienShopify} retour={retour} quand={quand} actions={actions} suiteAnnulation={suiteAnnulation} />}
      <details className="dm-details" data-verifie>
        <summary className="dm-details-resume">{GESTE.ceQueJaiVerifie}</summary>
        <p className="marge-nulle">{GESTE.verifie(quand(g.creeLe))}</p>
      </details>
    </article>
  );
}

// Articles d'un renvoi (référence et quantité données par une personne ; jamais un nom de produit).
function Articles({ g }: { g: GesteLu }) {
  if (g.type !== 'renvoi' || g.lignes === null || g.lignes.length === 0) return null;
  return (
    <section aria-label={GESTE.renvoi.articles}>
      <p className="dm-etiquette marge-nulle">{GESTE.renvoi.articles}</p>
      <ul className="marge-nulle" data-articles-renvoi>{g.lignes.map((l) => <li key={l.sku}>{GESTE.renvoi.article(l.sku, l.quantite)}</li>)}</ul>
    </section>
  );
}

function LienShopify({ lien }: { lien: string | null }) {
  return lien === null
    ? <p className="caption secondaire marge-nulle">{GESTE.sansLien}</p>
    : <a href={lien} target="_blank" rel="noopener noreferrer" data-lien-shopify>{GESTE.ouvrirShopify}</a>;
}

function Suite({ g, clic, reponse, lienShopify, retour, quand, actions, suiteAnnulation }: Omit<PropsFicheGeste, 'lienDemande'>) {
  const cache = (
    <>
      <input type="hidden" name="id" value={g.id} />
      <input type="hidden" name="retour" value={retour} />
    </>
  );
  if (g.etat === 'a_confirmer') {
    const idMotif = `motif-geste-${g.id}`;
    return (
      <>
        <section aria-label={GESTE.ceQueJeVaisFaire}>
          <p className="dm-etiquette marge-nulle">{GESTE.ceQueJeVaisFaire}</p>
          <ol className="marge-nulle" data-etapes>{etapesDe(g.voie, suiteAnnulation).map((e) => <li key={e}>{e}</li>)}</ol>
        </section>
        {g.type === 'adresse' && <><p className="marge-nulle">{GESTE.consigneAdresse}</p><LienShopify lien={lienShopify} /></>}
        <Articles g={g} />
        {reponse !== null && <Reponse r={reponse} id={g.id} />}
        {clic !== null && clic.permis ? (
          <form action={actions.confirmer} className="formulaire" data-geste="confirmer">
            {cache}
            <label className="dm-fiche-case">
              <input type="checkbox" name="confirme" value="oui" required />
              <span>{GESTE.confirme[g.type]}</span>
            </label>
            <BoutonAction className="bouton bouton-principal" attributs={{ 'data-confirmer-geste': String(g.id) }}>{GESTE.bouton[g.voie]}</BoutonAction>
            <p className="caption secondaire marge-nulle">{GESTE.apresClic}</p>
          </form>
        ) : (
          <p className="message-etat etat-attention" data-clic-bloque={clic === null || clic.permis ? 'inconnu' : clic.motif}>
            {clic === null || clic.permis ? GESTE.bloque.reglages_illisibles : GESTE.bloque[clic.motif]}
          </p>
        )}
        <div className="dm-entete-gestes">
          <GesteReplie resume={GESTE.refuser} cle="refuser">
            <form action={actions.refuser} className="formulaire" data-geste="refuser">
              {cache}
              <label className="champ-etiquete" htmlFor={idMotif}><span className="dm-etiquette">{GESTE.motif}</span></label>
              <textarea id={idMotif} name="motif" className="champ zone" rows={3} minLength={MOTIF_REFUS_MIN} maxLength={MOTIF_REFUS_MAX} required aria-describedby={`${idMotif}-aide`} />
              <p id={`${idMotif}-aide`} className="caption secondaire marge-nulle">{GESTE.motifAide}</p>
              <BoutonAction className="bouton bouton-secondaire" attributs={{ 'data-refuser-geste': String(g.id) }}>{GESTE.envoyerRefus}</BoutonAction>
            </form>
          </GesteReplie>
          <GesteReplie resume={GESTE.sansObjet} cle="sans_objet">
            <form action={actions.sansObjet} className="formulaire" data-geste="sans_objet">
              {cache}
              <label className="dm-fiche-case">
                <input type="checkbox" name="confirme" value="oui" required />
                <span>{GESTE.sansObjetConfirme}</span>
              </label>
              <BoutonAction className="bouton bouton-secondaire" attributs={{ 'data-sans-objet-geste': String(g.id) }}>{GESTE.sansObjetBouton}</BoutonAction>
            </form>
          </GesteReplie>
        </div>
      </>
    );
  }
  const confirme = g.confirmePar !== null && g.confirmeLe !== null
    ? <p className="marge-nulle" data-confirme-par>{GESTE.confirmePar(g.confirmePar, quand(g.confirmeLe))}</p>
    : g.position === 'auto' ? <p className="marge-nulle">{GESTE.confirmeAuto}</p> : null;
  // « Je m'en occupe » seulement si la porte est ouverte à l'affichage ; sinon ce qui se passe vraiment (pause, envois coupés, action coupée).
  const enCours = clic !== null && clic.permis
    ? <p className="marge-nulle" data-en-cours>{GESTE.jeMEnOccupe}</p>
    : <p className="message-etat etat-attention" data-porte-fermee={clic === null || clic.permis ? 'reglages_illisibles' : clic.motif}>
      {GESTE.enCours[clic === null || clic.permis ? 'reglages_illisibles' : clic.motif]}</p>;
  // H13 (correction 16) : fiche née en automatique, rien commencé, porte automatique fermée à l'instant : elle passe par le clic « à confirmer ».
  if (g.etat === 'confirme' && clic !== null && clic.permis && clic.confirmer === true) {
    return (
      <>
        <p className="message-etat etat-attention" data-auto-en-attente>{GESTE.autoEnAttente}</p>
        <section aria-label={GESTE.ceQueJeVaisFaire}>
          <p className="dm-etiquette marge-nulle">{GESTE.ceQueJeVaisFaire}</p>
          <ol className="marge-nulle" data-etapes>{etapesDe(g.voie, suiteAnnulation).map((e) => <li key={e}>{e}</li>)}</ol>
        </section>
        {g.type === 'adresse' && <><p className="marge-nulle">{GESTE.consigneAdresse}</p><LienShopify lien={lienShopify} /></>}
        {reponse !== null && <Reponse r={reponse} id={g.id} />}
        <form action={actions.confirmer} className="formulaire" data-geste="confirmer">
          {cache}
          <label className="dm-fiche-case">
            <input type="checkbox" name="confirme" value="oui" required />
            <span>{GESTE.confirme[g.type]}</span>
          </label>
          <BoutonAction className="bouton bouton-principal" attributs={{ 'data-confirmer-geste': String(g.id) }}>{GESTE.bouton[g.voie]}</BoutonAction>
          <p className="caption secondaire marge-nulle">{GESTE.apresClic}</p>
        </form>
      </>
    );
  }
  // Revue H13 (M10) : « Je reprends la main » sur une étape qui attend autre chose qu'un clic (core/gestes.ts ETAPES_REPRENABLES), toujours permis,
  // jamais pendant un appel à Shopify ou Futurlog. Rien ne part : la fiche se clôt (store/gestes.ts constaterGeste).
  const reprendre = g.etat === 'confirme' && g.etape !== null && (ETAPES_REPRENABLES as readonly string[]).includes(g.etape)
    ? (
      <form action={actions.constater} className="formulaire" data-geste="constat_repris">
        {cache}
        <input type="hidden" name="constat" value="repris" />
        <BoutonAction className="bouton bouton-secondaire" attributs={{ 'data-constat-geste': 'repris' }}>{GESTE.constat.repris}</BoutonAction>
      </form>
    ) : null;
  // H13 : étapes qui attendent autre chose qu'un clic (annulation faite par une personne dans Shopify, annulation lancée, transporteur) : dites.
  const etape = g.etape !== null && Object.hasOwn(GESTE.etapeEnCours, g.etape) ? g.etape as keyof typeof GESTE.etapeEnCours : null;
  if (g.etat === 'confirme' && etape !== null) {
    const idNumero = `numero-renvoi-${g.id}`;
    return (
      <>
        {confirme}
        <p className="marge-nulle" data-etape-en-cours={etape}>{GESTE.etapeEnCours[etape]}</p>
        {(etape === 'annulation_shopify_main' || etape === 'renvoi_shopify_main') && <LienShopify lien={lienShopify} />}
        {g.type === 'renvoi' && <Articles g={g} />}
        {etape === 'attente_expedition_renvoi' && g.detail === 'renvoi_non_transmis' && <p className="message-etat etat-attention" data-renvoi-non-transmis>{GESTE.renvoi.nonTransmis}</p>}
        {etape === 'renvoi_shopify_main' && g.constat === 'renvoi_cree_main' && g.commandeRenvoi !== null && (
          <p className="marge-nulle" data-renvoi-note>{GESTE.renvoi.numeroNote(g.commandeRenvoi, g.constatPar ?? '', g.constatLe ? quand(g.constatLe) : '')}</p>
        )}
        {etape === 'renvoi_shopify_main' && g.constat === null && actions.noterRenvoi !== undefined && (
          <form action={actions.noterRenvoi} className="formulaire" data-geste="noter_renvoi">
            {cache}
            <label className="champ-etiquete" htmlFor={idNumero}><span className="dm-etiquette">{GESTE.renvoi.numero}</span></label>
            <input id={idNumero} name="numero" className="champ" inputMode="numeric" pattern="#?[0-9]{4,7}" required aria-describedby={`${idNumero}-aide`} />
            <p id={`${idNumero}-aide`} className="caption secondaire marge-nulle">{GESTE.renvoi.numeroAide}</p>
            <BoutonAction className="bouton bouton-principal" attributs={{ 'data-noter-renvoi': String(g.id) }}>{GESTE.renvoi.noter}</BoutonAction>
          </form>
        )}
        {(clic === null || !clic.permis) && enCours}
        {reprendre}
      </>
    );
  }
  if (g.etat === 'confirme') return <>{confirme}{enCours}{reprendre}</>;
  if (g.etat === 'attente_futurlog') {
    if (g.constat !== null) {
      const par = g.constatPar ?? '';
      const le = g.constatLe ? quand(g.constatLe) : '';
      return (
        <>
          {confirme}
          <p className="marge-nulle" data-constat={g.constat}>{g.constat === 'repris' ? GESTE.constatRepris(par, le) : GESTE.constatDit(par, le)}</p>
          {g.constat !== 'repris' && enCours}
        </>
      );
    }
    const bouton = (constat: string, texte: string, principal: boolean) => (
      <form action={actions.constater} className="formulaire" data-geste={`constat_${constat}`} key={constat}>
        {cache}
        <input type="hidden" name="constat" value={constat} />
        <BoutonAction className={`bouton ${principal ? 'bouton-principal' : 'bouton-secondaire'}`} attributs={{ 'data-constat-geste': constat }}>{texte}</BoutonAction>
      </form>
    );
    return (
      <>
        {confirme}
        <p className="marge-nulle">{GESTE.attente(quand(g.confirmeLe ?? g.creeLe))}</p>
        {reponse !== null && <Reponse r={reponse} id={g.id} />}
        <div className="dm-entete-gestes" data-constats>
          {clic !== null && clic.permis
            ? bouton('futurlog_fait', GESTE.constat[g.type], false)
            : <p className="caption secondaire marge-nulle" data-clic-bloque={clic === null || clic.permis ? 'inconnu' : clic.motif}>{clic === null || clic.permis ? GESTE.bloque.reglages_illisibles : GESTE.bloque[clic.motif]}</p>}
          {bouton('futurlog_trop_tard', GESTE.constat.trop_tard, false)}
          {bouton('repris', GESTE.constat.repris, false)}
        </div>
        {g.type === 'adresse' && <LienShopify lien={lienShopify} />}
      </>
    );
  }
  if (g.etat === 'fait') {
    const suite = g.type === 'annulation' && g.detail !== null && Object.hasOwn(GESTE.faitAnnulationDe, g.detail) ? g.detail : null;
    const fait = suite === null ? GESTE.fait[g.type] : GESTE.faitAnnulationDe[suite];
    return <>{confirme}<p className={suite === null ? 'marge-nulle' : 'message-etat etat-attention marge-nulle'} data-fait={suite ?? 'ordinaire'}>{fait(quand(g.faitLe ?? g.creeLe))}</p></>;
  }
  if (g.etat === 'trop_tard') {
    const t13 = g.type === 'annulation' && (g.reponseT13 === 'planifiee' || g.reponseT13 === 'envoyee') ? g.reponseT13 : null;
    return (
      <>{confirme}<p className={`message-etat ${t13 === null ? 'etat-attention' : 'etat-envoi'}`} data-trop-tard={t13 ?? 'equipe'}>{t13 === null ? GESTE.tropTard[g.type] : GESTE.tropTardReponse[t13]}</p>
        {g.type === 'adresse' && <LienShopify lien={lienShopify} />}</>
    );
  }
  if (g.etat === 'refuse') {
    return (
      <>
        <p className="marge-nulle">{GESTE.refusePar(g.refusePar ?? '', g.refuseLe ? quand(g.refuseLe) : '')}</p>
        {g.motifRefus !== null && <p className="caption secondaire marge-nulle">{GESTE.motifDit(g.motifRefus)}</p>}
      </>
    );
  }
  // Une adresse confirmée (« C'est fait dans Shopify ») puis close sans demande aboutie chez Futurlog : Shopify a peut-être déjà la nouvelle adresse.
  const remettre = g.type === 'adresse' && g.confirmePar !== null && g.detail !== 'adresse_inchangee'
    ? <><p className="message-etat etat-attention marge-nulle" data-adresse-a-remettre>{GESTE.adresseARemettre}</p><LienShopify lien={lienShopify} /></> : null;
  if (g.etat === 'sans_objet') {
    if (g.detail === 'ambigu_verifie') return <>{confirme}<p className="marge-nulle">{GESTE.verifiePar(g.sansObjetPar ?? '', g.sansObjetLe ? quand(g.sansObjetLe) : '')}</p></>;
    if (g.sansObjetPar !== null) return <p className="marge-nulle">{GESTE.closePar(g.sansObjetPar, g.sansObjetLe ? quand(g.sansObjetLe) : '')}</p>;
    if (g.detail === 'repris') return <>{confirme}<p className="marge-nulle">{g.constatPar !== null && g.constatLe !== null ? GESTE.constatRepris(g.constatPar, quand(g.constatLe)) : GESTE.reprise}</p></>;
    const phrase = g.detail !== null && Object.hasOwn(GESTE.plusPossibleDe, g.detail) ? GESTE.plusPossibleDe[g.detail as keyof typeof GESTE.plusPossibleDe] : GESTE.plusPossible;
    return <>{confirme}<p className="marge-nulle" data-detail={g.detail ?? 'inconnu'}>{phrase} {GESTE.demandeRevient}</p>{remettre}</>;
  }
  if (g.etat === 'echec') {
    const phrase = g.detail !== null && Object.hasOwn(GESTE.echecDe, g.detail) ? GESTE.echecDe[g.detail as keyof typeof GESTE.echecDe] : GESTE.echec;
    return <>{confirme}<p className="message-etat etat-echec" data-detail={g.detail ?? 'inconnu'}>{phrase}</p>{remettre ?? <LienShopify lien={lienShopify} />}</>;
  }
  // `ambigu` : où vérifier selon la voie ; une personne qui a vérifié clôt la fiche (store/gestes.ts classerGesteSansObjet, auteur et heure gardés).
  return (
    <>
      {confirme}
      <p className="message-etat etat-echec" data-ambigu={g.detail ?? 'inconnu'}>{g.detail === 'ordercancel_apres_f6_ambigu' ? GESTE.ambiguOrderCancel : GESTE.ambiguDe[g.voie]}</p>
      <LienShopify lien={lienShopify} />
      <form action={actions.sansObjet} className="formulaire" data-geste="verifie">
        {cache}
        <label className="dm-fiche-case">
          <input type="checkbox" name="confirme" value="oui" required />
          <span>{GESTE.verifieConfirme}</span>
        </label>
        <BoutonAction className="bouton bouton-secondaire" attributs={{ 'data-verifie-geste': String(g.id) }}>{GESTE.verifieBouton}</BoutonAction>
      </form>
    </>
  );
}

// --- Vues de la liste, du bloc d'une demande et du lien d'Aujourd'hui (pures ; les pages lisent la base et passent le rendu d'une fiche). Une lecture
// en échec (null) se dit toujours, jamais une liste vide (docs/ux-equipe.md §3.9 ter).

export function ListeGestes({ reels, fiche }: { reels: GesteLu[] | null; fiche: (g: GesteLu) => ReactNode }) {
  return (
    <section className="section" aria-labelledby="titre-actions" data-gestes="reels">
      <h2 id="titre-actions" className="display-sm">{GESTE.titreListe}</h2>
      {reels === null
        ? <p className="message-etat etat-attention" role="status" data-gestes-illisibles>{GESTE.illisible}</p>
        : reels.length === 0 ? <p className="secondaire" data-vide>{GESTE.vide}</p> : <ul className="dm-messages">{reels.map(fiche)}</ul>}
    </section>
  );
}

// Essais : null (lecture en échec) se dit, jamais une liste vide silencieuse ; aucune fiche d'essai : rien.
export function EssaisGestes({ essais, fiche }: { essais: GesteLu[] | null; fiche: (g: GesteLu) => ReactNode }) {
  if (essais === null) {
    return (
      <section className="section" aria-labelledby="titre-actions-essais" data-gestes="essais">
        <h2 id="titre-actions-essais" className="display-sm">{GESTE.titreEssais}</h2>
        <p className="message-etat etat-attention" role="status" data-gestes-illisibles>{GESTE.illisibleEssais}</p>
      </section>
    );
  }
  if (essais.length === 0) return null;
  return (
    <section className="section" aria-labelledby="titre-actions-essais" data-gestes="essais">
      <h2 id="titre-actions-essais" className="display-sm">{GESTE.titreEssais}</h2>
      <p className="caption secondaire">{GESTE.aideEssais}</p>
      <ul className="dm-messages">{essais.map(fiche)}</ul>
    </section>
  );
}

// Bloc d'une demande : rien sans fiche ; lecture en échec dite ; lien vers la page « À confirmer ».
export function BlocGestesDemande({ gestes, retour, fiche }: { gestes: GesteLu[] | null; retour: string | null; fiche: (g: GesteLu) => ReactNode }) {
  if (gestes !== null && gestes.length === 0) return null;
  return (
    <section className="section" id="actions" aria-labelledby="titre-actions-demande" data-gestes-demande>
      <h2 id="titre-actions-demande" className="display-sm">{GESTE.titreDemande}</h2>
      <MessageRetourGeste code={retour} />
      {gestes === null
        ? <p className="message-etat etat-attention" role="status" data-gestes-illisibles>{GESTE.illisible}</p>
        : <ul className="dm-messages">{gestes.map(fiche)}</ul>}
      <Link href="/remboursements" className="caption" data-lien-liste-gestes>{GESTE.voirListe}</Link>
    </section>
  );
}

// H13, fin (h12/h13-fin.md §2.3 a) : constat de renvoi sur la page d'une demande, avec les articles (référence, quantité ; 5 au plus,
// la première ligne visible, les autres repliées). Dessiné seulement si le renvoi n'est pas coupé (position lue par la page ; illisible : rien) ; « perte confirmée » seulement si « renvoi après perte » est ouvert dans
// Réglages. L'action serveur relit tout (store/gestes.ts preparerRenvoiReel). `retour` : montré ici quand la demande n'a encore aucune fiche.
export interface PropsPreparerRenvoi { dossierId: number; position: 'coupe' | 'confirme' | 'auto' | null; perte: boolean; action: Action; retour: string | null }
export function PreparerRenvoi({ dossierId, position, perte, action, retour }: PropsPreparerRenvoi) {
  if (position !== 'confirme' && position !== 'auto') return null;
  const constats = perte ? (['futurlog_reconnait_erreur', 'perte_confirmee'] as const) : (['futurlog_reconnait_erreur'] as const);
  const ligne = (i: number) => (
    <div className="dm-renvoi-ligne" key={i} data-ligne-renvoi={i}>
      <label className="champ-etiquete"><span className="dm-etiquette">{GESTE.renvoi.reference(i)}</span>
        <input name={`sku_${i}`} className="champ" maxLength={60} required={i === 1} /></label>
      <label className="champ-etiquete"><span className="dm-etiquette">{GESTE.renvoi.quantite(i)}</span>
        <input name={`quantite_${i}`} className="champ" type="number" min={1} max={RENVOI_QUANTITE_MAX} required={i === 1} /></label>
    </div>
  );
  return (
    <section className="section" aria-labelledby="titre-preparer-renvoi" data-preparer-renvoi={position}>
      <h2 id="titre-preparer-renvoi" className="display-sm">{GESTE.renvoi.titre}</h2>
      {retour !== null && <MessageRetourGeste code={retour} />}
      <form action={action} className="formulaire carte" data-geste="preparer_renvoi">
        <p className="secondaire marge-nulle">{GESTE.renvoi.aide} {GESTE.renvoi.ensuite[position]}</p>
        <input type="hidden" name="dossier" value={dossierId} />
        <fieldset className="dm-renvoi-constats">
          {constats.map((c, i) => (
            <label className="dm-fiche-case" key={c}>
              <input type="radio" name="constat" value={c} required defaultChecked={i === 0} />
              <span>{GESTE.renvoi.constat[c]}</span>
            </label>
          ))}
        </fieldset>
        {ligne(1)}
        <details className="dm-renvoi-autres">
          <summary>{GESTE.renvoi.autres}</summary>
          <div className="formulaire">{Array.from({ length: RENVOI_LIGNES_MAX - 1 }, (_, k) => ligne(k + 2))}</div>
        </details>
        <label className="dm-fiche-case">
          <input type="checkbox" name="confirme" value="oui" required />
          <span>{GESTE.renvoi.confirme}</span>
        </label>
        <BoutonAction className="bouton bouton-principal" attributs={{ 'data-preparer-renvoi-bouton': String(dossierId) }}>{GESTE.renvoi.bouton}</BoutonAction>
      </form>
    </section>
  );
}

// Lien d'Aujourd'hui : `n` actions réelles à confirmer ; 0 : rien ; null (lecture en échec) : dit.
export function LienGestes({ n }: { n: number | null }) {
  if (n === 0) return null;
  if (n === null) return <p className="aj-journal etat-attention" role="status" data-lien="gestes-illisibles">{GESTE.illisibleAujourdhui} <Link href="/remboursements">{GESTE.voirListe}</Link></p>;
  return <p className="aj-journal" data-lien="gestes"><Link href="/remboursements">{GESTE.lienAujourdhui(n)}</Link></p>;
}
