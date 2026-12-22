// Demandes (lot U4, docs/ux-equipe.md §3.2) : retrouver une conversation et voir d'un coup d'œil qui s'en occupe. Contrôle segmenté à trois états
// (paramètre `vue` : a-vous, attente, traitees, reglees, et autres quand cet onglet n'est pas vide ; défaut a-vous, donc `/dossiers` et `/dossiers?vue=a-vous` montrent la même liste : l'accueil y
// mène par « Voir les N ») et un filtre Sujet (paramètre `sujet`, liste fermée). Groupe, sujet, comptes et pagination sont calculés en base
// (lib/demandes-base.ts) ; le nom de la cliente arrive de Shopify ensuite, sans retenir la page.
// Administration : l'ancienne liste (filtres flux et état, tableau des dossiers) reste entière dans les Détails techniques, rendus pour elle seule.
import { EtiquetteEcran } from '../../../../components/etiquette-ecran.tsx';
import { ReglagesEcran } from '../../../../components/reglages-ecran.tsx';
import { perimetreActif } from '../../../../lib/perimetre.ts';
import Link from 'next/link';
import { base } from '../../../../lib/base.ts';
import { AttentesNommees, LignesSuiviNommees, ListeDemandesNommees, TableDossiersNommes } from '../../../../components/dossiers-nommes.tsx';
import { EtatVide } from '../../../../lib/affichage.tsx';
import { clientesDesDossiers, compterDemandes, lireAttentesDuService, lireDemandes, lireDemandesParCliente, requeteNumerosCites, sujetsDesDossiers, traitementsDesDemandes } from '../../../../lib/demandes-base.ts';
import { nomDuLien } from '../../../../lib/journal.ts';
import { AFFICHAGES, hrefDemandes, libelleTri, lireAffichage, lireFuturlog, lireNonReglees, lireTri, lireVerifier, phraseVide, phraseVideSimule, trisDe } from '../../../../lib/demandes-clientes.ts';
import type { EtatListe } from '../../../../lib/demandes-clientes.ts';
import { FAMILLE_GROUPE, SEUILS_NON_REGLEES } from '../../../../lib/demandes-etat.ts';
import { DemandesParCliente } from '../../../../components/demandes-par-cliente.tsx';
import { GROUPE_DE_VUE, SUJETS_FILTRE, VUES, VUE_PAR_DEFAUT, VUE_SIMULE, estVueGroupe, libelleSujet, libelleVue, lireSujet, lireVue, sujetAffiche } from '../../../../lib/demandes.ts';
import { compterSuivi, lireSuiviDeLaVue } from '../../../../lib/suivi-base.ts';
import { ETATS_ETAPE, ETAPES_FILTRE, FILTRE_SUIVI_DEFAUT, MODES_FILTRE, ORDRES, PERIODES, filtreActif, lireFiltreSuivi } from '../../../../lib/suivi.ts';
import { SyntheseSuiviVue } from '../../../../components/suivi-liste.tsx';
import type { LiensCartes } from '../../../../components/suivi-liste.tsx';
import { CeQuiManque } from '../../../../components/ce-qui-manque.tsx';
import { SUIVI } from '../../../../lib/vocabulaire-suivi.ts';
import { ChoixAuto } from '../../../../components/choix-auto.tsx';
import { libelleFlux, statut } from '../../../../lib/libelles.ts';
import { roleCourant } from '../../../../lib/role.ts';
import { NOM_CAMPAGNES } from '../../../../lib/noms-ecrans.ts';
import { DEMANDES, SENS_ETATS, SIMULE } from '../../../../lib/vocabulaire-equipe.ts';
import { LegendeEtats } from '../../../../components/marqueur-etat.tsx';
import { ETATS_FIL } from '../../../../../store/schema.ts';
import { LIMITE_LISTE, filtreDossiers, lecteurSql, listeDossiers, pageDeListe } from '../../../../../store/vue-client.ts';
import type { FiltreDossiers } from '../../../../../store/vue-client.ts';
import { demandesARemettreEnAttente } from '../../../../lib/rouvrir-en-attente.ts';
import { remettreEnAttenteAction } from '../../notifications/commandes-notifications.ts';
import '../demandes.css';
import '../suivi.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: DEMANDES.ongletNavigateur };

type Recherche = Record<string, string | string[] | undefined>;

// --- Administration : l'ancienne liste, inchangée (filtres `flux` et `etat`, pagination `pageAdmin`) ---

function hrefAdmin(r: Recherche, f: FiltreDossiers, page: number): string {
  const p = new URLSearchParams();
  for (const cle of ['vue', 'sujet', 'nonreglees', 'page', 'affichage', 'tri'] as const) if (typeof r[cle] === 'string') p.set(cle, r[cle] as string);
  if (f.flux !== null) p.set('flux', f.flux);
  if (f.etat !== null) p.set('etat', f.etat);
  if (page > 1) p.set('pageAdmin', String(page));
  return `/dossiers?${p.toString()}#details-techniques`;
}

async function ListeTechnique({ r, maintenant }: { r: Recherche; maintenant: Date }) {
  const filtre = filtreDossiers(r);
  const page = pageDeListe(r.pageAdmin);
  const l = lecteurSql(base().db);
  const [{ dossiers: liste, suivante }, flux] = await Promise.all([listeDossiers(l, filtre, maintenant, page), l.fluxConnus()]);
  const premier = (page - 1) * LIMITE_LISTE + 1;
  const ouvert = filtre.flux !== null || filtre.etat !== null || page > 1;
  return (
    <details className="dm-details" id="details-techniques" open={ouvert} data-details-techniques>
      <summary className="dm-details-resume"><span className="fort">Détails techniques</span><span className="secondaire">dossiers, flux et états du fil</span></summary>
      <div className="dm-details-corps">
        <form className="filtres" method="get" aria-label="Filtres des dossiers">
          {typeof r.vue === 'string' && <input type="hidden" name="vue" value={r.vue} />}
          {typeof r.sujet === 'string' && <input type="hidden" name="sujet" value={r.sujet} />}
          <label className="filtre">
            <span className="caption-mono secondaire">Flux</span>
            <select name="flux" defaultValue={filtre.flux ?? ''} className="champ champ-filtre">
              <option value="">Tous</option>
              {flux.map((f) => <option key={f} value={f}>{libelleFlux(f)}</option>)}
            </select>
          </label>
          <label className="filtre">
            <span className="caption-mono secondaire">État</span>
            <select name="etat" defaultValue={filtre.etat ?? ''} className="champ champ-filtre">
              <option value="">Tous</option>
              <option value="ouverts">Ouverts</option>
              <option value="clos">Clos</option>
              <optgroup label="État du fil">
                {ETATS_FIL.map((e) => <option key={e} value={e}>{statut('dossier', e).libelle}</option>)}
              </optgroup>
            </select>
          </label>
          <button type="submit" className="bouton bouton-secondaire">Filtrer</button>
        </form>
        <p className="secondaire marge-nulle">
          {page === 1 && !suivante ? `${liste.length} dossier${liste.length > 1 ? 's' : ''}` : liste.length === 0 ? `Page ${page}` : `Dossiers ${premier} à ${premier + liste.length - 1}`}.
          {' '}Ouverts d&apos;abord. Un dossier est clos par son état ou après 30 jours sans message. Agir sur une sélection : <Link href="/campagnes">{NOM_CAMPAGNES}</Link>.
        </p>
        {liste.length === 0
          ? <EtatVide variante="ligne">{page === 1 ? 'Aucun dossier pour ces filtres.' : 'Aucun dossier sur cette page.'}</EtatVide>
          : <TableDossiersNommes dossiers={liste} maintenant={maintenant} legende="Dossiers, ouverts d'abord puis les plus récents" />}
        {(page > 1 || suivante) && (
          <nav className="pagination" aria-label="Pages des dossiers">
            {page > 1 && <Link className="bouton bouton-secondaire" href={hrefAdmin(r, filtre, page - 1)}>Page précédente</Link>}
            <span className="code secondaire">page {page}</span>
            {suivante && <Link className="bouton bouton-secondaire" href={hrefAdmin(r, filtre, page + 1)}>Page suivante</Link>}
          </nav>
        )}
      </div>
    </details>
  );
}

// --- Liste de l'équipe ---

// Numéros de commande cités par les demandes lues (pour retrouver le nom de la cliente dans Shopify).
async function numerosCites(db: ReturnType<typeof base>['db'], ids: number[]): Promise<Map<number, string[]>> {
  const cites = new Map<number, string[]>();
  if (ids.length === 0) return cites;
  for (const c of await requeteNumerosCites(db, ids)) {
    if (c.dossierId === null) continue;
    const n = cites.get(c.dossierId) ?? [];
    n.push(...(c.retenu === null ? [] : [c.retenu]), ...c.extraits);
    cites.set(c.dossierId, [...new Set(n)]);
  }
  return cites;
}

export default async function Demandes({ searchParams }: { searchParams: Promise<Recherche> }) {
  const r = await searchParams;
  const vue = lireVue(r);
  const sujet = lireSujet(r);
  const affichage = lireAffichage(r);
  const tri = lireTri(r, affichage);
  const nonReglees = lireNonReglees(r);
  const futurlog = lireFuturlog(r);
  const filtres = { nonReglees, futurlog };
  // Lot L3 : « Simulé » est une vue à part (lib/demandes.ts, VUE_SIMULE) : ni groupe, ni affichage par cliente, ni tri, ni filtre « non réglées ».
  const simule = vue === VUE_SIMULE;
  const page = affichage === 'clientes' && !simule ? 1 : pageDeListe(r.page);
  const verifier = simule && lireVerifier(r); // filtre « À vérifier » : propre à l'onglet Simulé (JUGE-A-VERIFIER)
  // Lot S1 : « Suivi du service » (ancien onglet Simulé, même adresse `vue=simule`) : période, mode, état, étapes et ordre, écrits seulement dans cet onglet.
  const filtreSuivi = lireFiltreSuivi(r);
  const etat: EtatListe = { vue, sujet, affichage, tri, nonReglees, futurlog, verifier, suivi: filtreSuivi };
  const groupe = estVueGroupe(vue) ? GROUPE_DE_VUE[vue] : GROUPE_DE_VUE['a-vous'];
  const maintenant = new Date();
  const { db } = base();
  const [liste, parCliente, comptes, role, compteSuivi, suivi, attentes] = await Promise.all([
    !simule && affichage === 'demandes' ? lireDemandes(db, groupe, sujet, maintenant, page, tri, filtres) : null,
    !simule && affichage === 'clientes' ? lireDemandesParCliente(db, groupe, sujet, maintenant, tri, filtres) : null,
    compterDemandes(db, sujet, maintenant, filtres), roleCourant(),
    // Pastille de l'onglet « Suivi du service » : les demandes de la fenêtre (30 jours hors de l'onglet, sa période dedans) ; dans l'onglet sans « À vérifier »,
    // le total vient de la lecture de la liste. Une lecture en échec ne fait jamais tomber les autres onglets (pastille absente).
    simule && !verifier ? null : compterSuivi(db, sujet, maintenant, simule ? filtreSuivi.periode : undefined).catch(() => null),
    // Filtre « À vérifier » : les cibles viennent de la mesure du juge (une seule source), une lecture en échec dit « illisible », jamais une liste vide.
    simule ? lireSuiviDeLaVue(db, sujet, filtreSuivi, page, verifier, maintenant).catch(() => null) : null,
    // VUE-ATTENTES-CONVERSATION : onglet « En attente » seulement ; une lecture en échec est dite, la liste reste. ATTENTES-ONGLET-COHERENCE : la
    // cliente par la lecture de l'onglet (lireAttentesDuService), sous les mêmes filtres (Sujet, « Demandes non réglées »).
    vue === 'attente' ? lireAttentesDuService(db, maintenant, sujet, filtres).catch(() => null) : Promise.resolve(undefined),
  ]);
  const lues = simule ? (suivi?.lignes ?? []) : (liste?.lignes ?? parCliente?.segment ?? []);
  const pastilleSuivi = compteSuivi ?? suivi?.total ?? null;
  // Lignes listées par le bloc : jamais « Réponse de la cliente », déjà listée dessous (components/attentes-conversation.tsx, cadre `onglet`).
  const idsAttentes = [...new Set((attentes ?? []).filter((x) => x.attenteDe !== 'cliente').map((x) => x.dossierId))];
  const [cites, traitements, libellesAttentes, clientesAttentes, citesAttentes] = await Promise.all([
    numerosCites(db, lues.map((l) => l.id)),
    // « Traitées par le service » : ce que le service a fait ou aurait fait ; lecture en échec, la liste sans ces phrases.
    groupe === 'traitees' && !simule ? traitementsDesDemandes(db, lues.map((l) => l.id)).catch(() => undefined) : Promise.resolve(undefined),
    // « Ce que le service attend » : chaque ligne nommée par le sujet de la demande, jamais par son numéro ; lecture en échec, « Demande ».
    idsAttentes.length > 0 ? sujetsDesDossiers(db, idsAttentes)
      .then((m) => new Map([...m].map(([id, cle]) => [id, nomDuLien(null, sujetAffiche(cle))])))
      .catch(() => undefined) : Promise.resolve(undefined),
    // ATTENTES-NOMS : empreinte et commandes citées de ces demandes, pour lire le nom de la cliente ; lecture en échec, les sujets seuls.
    clientesDesDossiers(db, idsAttentes).catch(() => []),
    numerosCites(db, idsAttentes).catch(() => new Map<number, string[]>()),
  ]);
  // REGLEES-JUSTES-1222 : onglet Réglées, administration seule : les demandes closes en bloc qui attendaient la cliente, à remettre d'un clic. Rien à remettre : rien d'affiché.
  const aRemettre = vue === 'reglees' && role === 'admin' ? (await demandesARemettreEnAttente(db, maintenant).catch(() => [])).length : 0;
  const remises = typeof r.remises === 'string' && /^\d{1,5}$/.test(r.remises) ? Number(r.remises) : null;
  const vide = phraseVide(groupe, sujet, nonReglees, futurlog);
  const ordre = libelleTri(tri, vue);
  return (
    <>
      <header className="entete-page">
        {perimetreActif()
          ? <div className="entete-titre"><h1 className="display-md">{DEMANDES.titre}</h1><EtiquetteEcran /></div>
          : <h1 className="display-md">{DEMANDES.titre}</h1>}
      </header>
      <ReglagesEcran ecran="demandes" q={r} />
      {remises !== null && <p className="message-etat etat-envoi" role="status" data-remises>{DEMANDES.remises(remises)}</p>}
      {aRemettre > 0 && (
        <div className="message-etat etat-attention rangee" data-a-remettre={aRemettre}>
          <span>{DEMANDES.aRemettre(aRemettre)}</span>
          <form action={remettreEnAttenteAction} className="form-ligne"><button type="submit" className="bouton bouton-secondaire">{DEMANDES.remettre}</button></form>
        </div>
      )}

      <div className="dm-liste-outils">
        <nav className="segmente" aria-label={DEMANDES.vues}>
          {/* « Autres demandes » : ce qu'aucune règle des quatre autres ne prend, jamais caché ; l'onglet s'affiche dès qu'il n'est pas vide. */}
          {VUES.filter((v) => v !== 'autres' || comptes.autre > 0 || vue === 'autres').map((v) => (
            <Link key={v} href={hrefDemandes({ ...etat, vue: v })} aria-current={v === vue ? 'page' : undefined} data-vue={v}
              title={estVueGroupe(v) ? SENS_ETATS[GROUPE_DE_VUE[v]] : undefined}>
              {/* Réunion du 17/12 : la couleur de l'onglet est celle des étiquettes de ses demandes (qui doit agir), le sens en infobulle. */}
              {estVueGroupe(v) && <span className="dm-onglet-pastille" data-famille={FAMILLE_GROUPE[GROUPE_DE_VUE[v]]} aria-hidden="true" />}
              {libelleVue(v)}{estVueGroupe(v) ? <span className="dm-compte">{comptes[GROUPE_DE_VUE[v]]}</span> : pastilleSuivi !== null && <span className="dm-compte">{pastilleSuivi}</span>}
            </Link>
          ))}
        </nav>
        {/* Suivi du service : le sujet passe dans le formulaire des réglages (un seul « Afficher »). */}
        {!simule && <form className="dm-sujet" method="get" aria-label={DEMANDES.sujet}>
          {vue !== VUE_PAR_DEFAUT && <input type="hidden" name="vue" value={vue} />}
          {affichage !== 'demandes' && <input type="hidden" name="affichage" value={affichage} />}
          {tri !== 'recentes' && <input type="hidden" name="tri" value={tri} />}
          {nonReglees !== null && <input type="hidden" name="nonreglees" value={nonReglees} />}
          {futurlog && <input type="hidden" name="futurlog" value="1" />}
          {verifier && <input type="hidden" name="verifier" value="1" />}
          <label className="dm-sujet-champ">
            <span className="dm-etiquette">{DEMANDES.sujet}</span>
            <ChoixAuto name="sujet" defaultValue={sujet ?? ''} className="champ champ-filtre">
              <option value="">{DEMANDES.tousSujets}</option>
              {SUJETS_FILTRE.map((s) => <option key={s} value={s}>{libelleSujet(s)}</option>)}
            </ChoixAuto>
          </label>
          <noscript><button type="submit" className="bouton bouton-secondaire">{DEMANDES.afficher}</button></noscript>
        </form>}
      </div>

      {/* Lot UI 6 : au téléphone, les quatre réglages d'affichage (≈ 550 px avant la liste) se replient sous un résumé, comme ceux du Suivi ;
          ouverts sur ordinateur (résumé masqué par suivi.css). */}
      {!simule && <details className="sv-reglages" data-reglages-demandes>
        <summary className="sv-reglages-resume">
          <span className="sv-reglages-titre">{DEMANDES.reglagesAffichage}</span>
          <span className="caption secondaire">{[DEMANDES.affichages[affichage], libelleTri(tri, vue),
            nonReglees === null ? null : DEMANDES.nonReglees.seuil(nonReglees), futurlog ? DEMANDES.futurlog.attente : null].filter((x) => x !== null).join(' · ')}</span>
        </summary>
        <div className="sv-reglages-corps">
      <div className="dm-options">
        <div className="dm-option">
          <span className="dm-etiquette" id="dm-affichage">{DEMANDES.affichage}</span>
          <nav className="segmente" aria-labelledby="dm-affichage">
            {AFFICHAGES.map((a) => (
              <Link key={a} href={hrefDemandes({ ...etat, affichage: a })} aria-current={a === affichage ? 'page' : undefined} data-affichage={a}>
                {DEMANDES.affichages[a]}
              </Link>
            ))}
          </nav>
        </div>
        <div className="dm-option">
          <span className="dm-etiquette" id="dm-tri">{DEMANDES.tri}</span>
          <nav className="segmente" aria-labelledby="dm-tri">
            {trisDe(affichage).map((t) => (
              <Link key={t} href={hrefDemandes({ ...etat, tri: t })} aria-current={t === tri ? 'page' : undefined} data-tri={t}>
                {libelleTri(t, vue)}
              </Link>
            ))}
          </nav>
        </div>
        <div className="dm-option">
          <span className="dm-etiquette" id="dm-nonreglees">{DEMANDES.nonReglees.libelle}</span>
          <nav className="segmente" aria-labelledby="dm-nonreglees">
            <Link href={hrefDemandes({ ...etat, nonReglees: null })} aria-current={nonReglees === null ? 'page' : undefined} data-nonreglees="toutes">{DEMANDES.nonReglees.toutes}</Link>
            {SEUILS_NON_REGLEES.map((n) => (
              <Link key={n} href={hrefDemandes({ ...etat, nonReglees: n })} aria-current={n === nonReglees ? 'page' : undefined} data-nonreglees={n}>{DEMANDES.nonReglees.seuil(n)}</Link>
            ))}
          </nav>
          {nonReglees !== null && <p className="dm-option-aide caption" data-limite-nonreglees>{DEMANDES.nonReglees.limite}</p>}
        </div>
        <div className="dm-option">
          <span className="dm-etiquette" id="dm-futurlog">{DEMANDES.futurlog.libelle}</span>
          <nav className="segmente" aria-labelledby="dm-futurlog">
            <Link href={hrefDemandes({ ...etat, futurlog: false })} aria-current={!futurlog ? 'page' : undefined} data-futurlog="toutes">{DEMANDES.futurlog.toutes}</Link>
            <Link href={hrefDemandes({ ...etat, futurlog: true })} aria-current={futurlog ? 'page' : undefined} data-futurlog="attente" title={SENS_ETATS.futurlog}>{DEMANDES.futurlog.attente}</Link>
          </nav>
        </div>
      </div>
        </div>
      </details>}

      {/* Réglages du Suivi : ouverts sur ordinateur (le résumé est masqué par suivi.css), repliés au téléphone sous un résumé des choix en cours. */}
      {simule && (
        <details className="sv-reglages" data-reglages-suivi>
          <summary className="sv-reglages-resume">
            <span className="sv-reglages-titre">{SUIVI.reglages}</span>
            <span className="caption secondaire">{[SUIVI.periodes[filtreSuivi.periode], SUIVI.modes[filtreSuivi.mode], SUIVI.ordres[filtreSuivi.ordre],
              filtreSuivi.etat === null ? null : SUIVI.etats[filtreSuivi.etat], filtreSuivi.etape === 'toutes' ? null : SUIVI.etapes[filtreSuivi.etape], sujet === null ? null : libelleSujet(sujet),
              verifier ? SIMULE.aVerifier : null].filter((x) => x !== null).join(' · ')}</span>
          </summary>
          <div className="sv-reglages-corps">
        <form className="dm-sujet" method="get" aria-label={SUIVI.reglages}>
          <input type="hidden" name="vue" value={vue} />
          {verifier && <input type="hidden" name="verifier" value="1" />}
          {filtreSuivi.periode !== FILTRE_SUIVI_DEFAUT.periode && <input type="hidden" name="periode" value={filtreSuivi.periode} />}
          {filtreSuivi.mode !== FILTRE_SUIVI_DEFAUT.mode && <input type="hidden" name="mode" value={filtreSuivi.mode} />}
          {filtreSuivi.ordre !== FILTRE_SUIVI_DEFAUT.ordre && <input type="hidden" name="ordre" value={filtreSuivi.ordre} />}
          <label className="dm-sujet-champ">
            <span className="dm-etiquette">{SUIVI.etat}</span>
            <select name="etat" defaultValue={filtreSuivi.etat ?? ''} className="champ champ-filtre">
              <option value="">{SUIVI.tousEtats}</option>
              {ETATS_ETAPE.map((e) => <option key={e} value={e}>{SUIVI.etats[e]}</option>)}
            </select>
          </label>
          <label className="dm-sujet-champ">
            <span className="dm-etiquette">{SUIVI.etape}</span>
            <select name="etape" defaultValue={filtreSuivi.etape} className="champ champ-filtre">
              {ETAPES_FILTRE.map((e) => <option key={e} value={e}>{SUIVI.etapes[e]}</option>)}
            </select>
          </label>
          <label className="dm-sujet-champ">
            <span className="dm-etiquette">{DEMANDES.sujet}</span>
            <ChoixAuto name="sujet" defaultValue={sujet ?? ''} className="champ champ-filtre">
              <option value="">{DEMANDES.tousSujets}</option>
              {SUJETS_FILTRE.map((s) => <option key={s} value={s}>{libelleSujet(s)}</option>)}
            </ChoixAuto>
          </label>
          <noscript><button type="submit" className="bouton bouton-secondaire">{DEMANDES.afficher}</button></noscript>
        </form>
        <div className="dm-options">
          <div className="dm-option">
            <span className="dm-etiquette" id="sv-periode">{SUIVI.periode}</span>
            <nav className="segmente" aria-labelledby="sv-periode">
              {PERIODES.map((j) => (
                <Link key={j} href={hrefDemandes({ ...etat, suivi: { ...filtreSuivi, periode: j }, page: 1 })} aria-current={j === filtreSuivi.periode ? 'page' : undefined} data-periode={j}>{SUIVI.periodes[j]}</Link>
              ))}
            </nav>
          </div>
          <div className="dm-option">
            <span className="dm-etiquette" id="sv-mode">{SUIVI.mode}</span>
            <nav className="segmente" aria-labelledby="sv-mode">
              {MODES_FILTRE.map((m) => (
                <Link key={m} href={hrefDemandes({ ...etat, suivi: { ...filtreSuivi, mode: m }, page: 1 })} aria-current={m === filtreSuivi.mode ? 'page' : undefined} data-mode-filtre={m}>{SUIVI.modes[m]}</Link>
              ))}
            </nav>
          </div>
          <div className="dm-option">
            <span className="dm-etiquette" id="sv-ordre">{SUIVI.ordre}</span>
            <nav className="segmente" aria-labelledby="sv-ordre">
              {ORDRES.map((o) => (
                <Link key={o} href={hrefDemandes({ ...etat, suivi: { ...filtreSuivi, ordre: o }, page: 1 })} aria-current={o === filtreSuivi.ordre ? 'page' : undefined} data-ordre={o}>{SUIVI.ordres[o]}</Link>
              ))}
            </nav>
          </div>
          <div className="dm-option">
            <span className="dm-etiquette" id="dm-verifier">{SIMULE.filtre}</span>
            <nav className="segmente" aria-labelledby="dm-verifier">
              <Link href={hrefDemandes({ ...etat, verifier: false, page: 1 })} aria-current={verifier ? undefined : 'page'} data-verifier="toutes">{SIMULE.toutes}</Link>
              <Link href={hrefDemandes({ ...etat, verifier: true, page: 1 })} aria-current={verifier ? 'page' : undefined} data-verifier="a-verifier">{SIMULE.aVerifier}</Link>
            </nav>
            {verifier && <p className="dm-option-aide caption" data-explication-verifier>{SIMULE.aVerifierExplication}</p>}
          </div>
        </div>
          </div>
        </details>
      )}

      <div className="dm-explication-ligne">
        <p className="dm-explication caption" data-explication-vue={vue}>{simule ? SUIVI.explication : DEMANDES.explications[groupe]}</p>
        {!simule && <LegendeEtats />}
      </div>

      {simule ? (
        <section className="section" aria-label={SUIVI.region}>
          {suivi === null
            ? <EtatVide variante="ligne">{SUIVI.illisible}</EtatVide>
            : (
              <>
                {/* Lot S2 : la carte « Il manque quelque chose » pose le filtre et mène à « Ce qui manque », alors ouvert. */}
                {!verifier && <SyntheseSuiviVue s={suivi.synthese} etat={filtreSuivi.etat} liens={Object.fromEntries((['comme_equipe', 'different', 'attend', 'bloque'] as const).map((e) => [e,
                  `${hrefDemandes({ ...etat, suivi: { ...filtreSuivi, etat: filtreSuivi.etat === e ? null : e }, page: 1 })}${e === 'bloque' && filtreSuivi.etat !== e ? '#ce-qui-manque' : ''}`])) as LiensCartes} />}
                {!verifier && suivi.synthese.total > 0 && (
                  <CeQuiManque m={suivi.manques} admin={role === 'admin'} ouvert={filtreSuivi.etat === 'bloque' || filtreSuivi.etat === 'attend'}
                    lienAMain={hrefDemandes({ ...etat, suivi: { ...filtreSuivi, etat: 'attend' }, page: 1 })} />
                )}
                {suivi.lignes.length === 0
                  ? (
                    <EtatVide variante="ligne" action={filtreActif(filtreSuivi) || sujet !== null
                      ? <Link className="bouton bouton-secondaire" href={hrefDemandes({ ...etat, sujet: null, suivi: { ...FILTRE_SUIVI_DEFAUT, periode: filtreSuivi.periode }, page: 1 })}>{SUIVI.retirerFiltres}</Link> : undefined}>
                      {verifier ? phraseVideSimule(verifier, sujet) : filtreActif(filtreSuivi) || sujet !== null ? SUIVI.videFiltre : SUIVI.vide(filtreSuivi.periode)}
                    </EtatVide>
                  )
                  : <LignesSuiviNommees lignes={suivi.lignes} cites={cites} maintenant={maintenant} debut={suivi.debut} legende={SUIVI.legende(SUIVI.ordres[filtreSuivi.ordre])} />}
                {(page > 1 || suivi.suivante) && (
                  <nav className="pagination" aria-label={DEMANDES.pagination}>
                    {page > 1 && <Link className="bouton bouton-secondaire" href={hrefDemandes({ ...etat, page: page - 1 })}>{DEMANDES.pagePrecedente}</Link>}
                    <span className="caption secondaire">{DEMANDES.page(page)}</span>
                    {suivi.suivante && <Link className="bouton bouton-secondaire" href={hrefDemandes({ ...etat, page: page + 1 })}>{DEMANDES.pageSuivante}</Link>}
                  </nav>
                )}
              </>
            )}
        </section>
      ) : null}

      {vue === 'attente' && attentes !== undefined && <AttentesNommees attentes={attentes} clientes={clientesAttentes} cites={citesAttentes} maintenant={maintenant} tri={tri} libelles={libellesAttentes} filtre={sujet !== null || nonReglees !== null || futurlog} banniere={lues.length === 0} />}

      {/* Revue adverse du lot C : le bloc compte « Réponse de la cliente » comme cet onglet (mêmes filtres) ; un onglet vide dit « Aucune demande… ». */}
      {simule ? null : parCliente !== null ? (
        <section className="section" aria-label={DEMANDES.parCliente.region(libelleVue(vue))}>
          {parCliente.segment.length === 0
            ? <EtatVide variante="ligne">{vide}</EtatVide>
            : (
              <DemandesParCliente lecture={parCliente} cites={cites} maintenant={maintenant} vue={vue} tri={tri} total={comptes[groupe]}
                hrefParDemande={hrefDemandes({ ...etat, affichage: 'demandes' })} traitements={traitements} />
            )}
        </section>
      ) : (
        <section className="section" aria-label={libelleVue(vue)}>
          {lues.length === 0
            ? <EtatVide variante="ligne">{vide}</EtatVide>
            : <ListeDemandesNommees lignes={liste!.lignes} cites={cites} maintenant={maintenant} legende={tri === 'recentes' ? DEMANDES.legende : DEMANDES.legendeTri(ordre)} traitements={traitements} />}
          {(page > 1 || liste?.suivante) && (
            <nav className="pagination" aria-label={DEMANDES.pagination}>
              {page > 1 && <Link className="bouton bouton-secondaire" href={hrefDemandes({ ...etat, page: page - 1 })}>{DEMANDES.pagePrecedente}</Link>}
              <span className="caption secondaire">{DEMANDES.page(page)}</span>
              {liste?.suivante && <Link className="bouton bouton-secondaire" href={hrefDemandes({ ...etat, page: page + 1 })}>{DEMANDES.pageSuivante}</Link>}
            </nav>
          )}
        </section>
      )}

      {role === 'admin' && <ListeTechnique r={r} maintenant={maintenant} />}
    </>
  );
}
