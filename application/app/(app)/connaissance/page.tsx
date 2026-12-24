// « Base de connaissance » (H12 c et d, lot K5 ; conception connaissance.md §6.1, docs/ux-equipe.md). Page de l'équipe : mesures, ajouts de la
// semaine, questions sans réponse, puis toutes les informations filtrées. Lecture seule ici ; les gestes passent par commandes-connaissance.ts.
// Une lecture en échec se dit (« n'a pas pu être lu »), jamais une liste vide trompeuse.
import Link from 'next/link';
import { EnTete, EtatVide, Section } from '../../../lib/affichage.tsx';
import { auth } from '../../../auth.ts';
import { ReglagesEcran } from '../../../components/reglages-ecran.tsx';
import { base } from '../../../lib/base.ts';
import { quand } from '../../../lib/demandes.ts';
import { adresseListe, codeRetour, filtreActif, filtreDeParametres, motsDeRecherche, parQui, TAILLES_PAGE_CONNAISSANCE } from '../../../lib/connaissance.ts';
import type { FiltreEcran } from '../../../lib/connaissance.ts';
import { ChoixAuto } from '../../../components/choix-auto.tsx';
import { CONNAISSANCE, ETAT_INFORMATION, ORIGINE_INFORMATION } from '../../../lib/vocabulaire-connaissance.ts';
import { AjoutsRecents, CartesMesure, QuestionsSansReponse, RetourConnaissance, TableauInformations } from '../../../components/connaissance-vues.tsx';
import { chiffresConnaissance, listerInformations, questionsEnAttente, titresProduits } from '../../../../store/connaissance.ts';
import type { Chiffres, Information, QuestionEnAttente } from '../../../../store/connaissance.ts';
import { ETATS_INFORMATION, ORIGINES_INFORMATION } from '../../../../core/connaissance-controle.ts';
import './connaissance.css';
import { BoutonAction } from '../../../components/conversation-client.tsx';
import { verifierLaSelection } from './commandes-connaissance.ts';

export const dynamic = 'force-dynamic';
export const metadata = { title: CONNAISSANCE.ongletNavigateur };

const RECENTS = 6;
const QUESTIONS = 20;

export default async function PageConnaissance({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [p, session] = await Promise.all([searchParams, auth()]);
  const moi = session?.user?.email?.trim().toLowerCase() ?? '';
  const f = filtreDeParametres(p);
  const maintenant = new Date();
  const { db } = base();
  // Une connexion (max 1) : lectures l'une après l'autre ; chacune peut échouer seule.
  const chiffres: Chiffres | null = await chiffresConnaissance(db, maintenant).catch(() => null);
  const produits = await titresProduits(db).catch(() => [] as { produitId: number; titre: string }[]);
  const recents: Information[] | null = await listerInformations(db, { depuis: new Date(maintenant.getTime() - 7 * 86_400_000), limite: RECENTS }).then((r) => r.lignes, () => null);
  const questions: QuestionEnAttente[] | null = await questionsEnAttente(db, QUESTIONS).catch(() => null);
  const liste = await listerInformations(db, {
    ...(f.produitId === null ? {} : { produitId: f.produitId }), ...(f.etat === null ? {} : { etat: f.etat }), ...(f.origine === null ? {} : { origine: f.origine }),
    limite: f.parPage, decalage: (f.page - 1) * f.parPage,
  }, motsDeRecherche(f.recherche)).catch(() => null);
  const titres = new Map(produits.map((x) => [x.produitId, x.titre]));
  const date = (d: Date) => quand(d, maintenant);
  const qui = (a: string) => parQui(a, moi);
  const vide = chiffres !== null && liste !== null && liste.total === 0 && !filtreActif(f) && (questions?.length ?? 0) === 0;
  // Un seul bouton principal par écran (tour 2 de la flotte) : base vide, « Ajouter » vit dans l'état vide seul ; base remplie, le geste du jour
  // est « Vérifier la sélection » (informations à trier), donc « Ajouter » passe en secondaire dans l'en-tête.
  const ajouter = (variante: 'principal' | 'secondaire') => <Link href="/connaissance/nouvelle" className={`bouton bouton-${variante}`}>{CONNAISSANCE.ajouter}</Link>;
  return (
    <>
      <div className="entete-reglages">
        <EnTete titre={CONNAISSANCE.titre} phrase={CONNAISSANCE.intro} {...(vide ? {} : { actions: ajouter('secondaire') })} />
        <ReglagesEcran ecran="connaissance" q={p} />
      </div>
      <RetourConnaissance code={codeRetour(p.info)} />
      {vide ? <EtatVide action={ajouter('principal')}>{CONNAISSANCE.vide}</EtatVide> : (
        <>
          <CartesMesure c={chiffres} />
          <Section titre={CONNAISSANCE.semaine} id="kc-semaine">
            {recents === null ? <EtatVide variante="ligne">{CONNAISSANCE.indisponible}</EtatVide> : <AjoutsRecents lignes={recents} quand={date} qui={qui} />}
          </Section>
          <Section titre={CONNAISSANCE.toutes} id="kc-toutes">
            <form className="filtres" method="get" action="/connaissance" role="search" aria-label={CONNAISSANCE.toutes}>
              <label className="champ-etiquete">
                <span className="caption secondaire">{CONNAISSANCE.filtres.recherche}</span>
                <input className="champ champ-filtre" type="search" name="q" defaultValue={f.recherche} maxLength={80} placeholder={CONNAISSANCE.filtres.rechercheAide} />
              </label>
              <label className="champ-etiquete">
                <span className="caption secondaire">{CONNAISSANCE.filtres.produit}</span>
                <select className="champ champ-filtre" name="produit" defaultValue={f.produitId === null ? '' : String(f.produitId)}>
                  <option value="">{CONNAISSANCE.filtres.tous}</option>
                  {produits.map((x) => <option key={x.produitId} value={x.produitId}>{x.titre}</option>)}
                </select>
              </label>
              <label className="champ-etiquete">
                <span className="caption secondaire">{CONNAISSANCE.filtres.etat}</span>
                <select className="champ champ-filtre" name="etat" defaultValue={f.etat ?? ''}>
                  <option value="">{CONNAISSANCE.filtres.tous}</option>
                  {ETATS_INFORMATION.map((e) => <option key={e} value={e}>{ETAT_INFORMATION[e].libelle}</option>)}
                </select>
              </label>
              <label className="champ-etiquete">
                <span className="caption secondaire">{CONNAISSANCE.filtres.origine}</span>
                <select className="champ champ-filtre" name="origine" defaultValue={f.origine ?? ''}>
                  <option value="">{CONNAISSANCE.filtres.toutes}</option>
                  {ORIGINES_INFORMATION.map((o) => <option key={o} value={o}>{ORIGINE_INFORMATION[o]}</option>)}
                </select>
              </label>
              <button type="submit" className="bouton bouton-secondaire">{CONNAISSANCE.filtres.appliquer}</button>
              {filtreActif(f) && <Link href="/connaissance" className="bouton bouton-secondaire">{CONNAISSANCE.filtres.effacer}</Link>}
            </form>
            {liste === null ? <EtatVide variante="ligne">{CONNAISSANCE.indisponible}</EtatVide>
              : liste.total === 0 ? <EtatVide variante="ligne">{CONNAISSANCE.videFiltre}</EtatVide>
                : (
                  <>
                    <TableauInformations lignes={liste.lignes} quand={date} lot="kc-lot" />
                    {liste.lignes.some((e) => e.etat === 'proposee') && (
                      <form id="kc-lot" action={verifierLaSelection} className="kc-geste">
                        <BoutonAction className="bouton bouton-principal">{CONNAISSANCE.verifierSelection}</BoutonAction>
                      </form>
                    )}
                  </>
                )}
            {liste !== null && liste.total > 0 && <PagesConnaissance f={f} total={liste.total} />}
          </Section>
          {/* Après le tableau (docs/ux-equipe.md, conception §6.1) : à 390 px, la recherche n'est plus enfouie sous les questions. */}
          <Section titre={CONNAISSANCE.questions} id="kc-questions">
            <p className="secondaire marge-nulle">{CONNAISSANCE.questionsIntro}</p>
            <QuestionsSansReponse questions={questions} titres={titres} />
            {questions !== null && chiffres !== null && chiffres.questionsSansReponse > questions.length && (
              <p className="caption secondaire marge-nulle">{CONNAISSANCE.questionsAffichees(questions.length, chiffres.questionsSansReponse)}</p>
            )}
          </Section>
        </>
      )}
    </>
  );
}

// Réunion du 2026-12-17 : « Page suivante » ressort (bouton plein), la page courante est dite, et le nombre de lignes se règle (20, 50, 100 ; gardé
// dans l'adresse). Le choix s'applique dès qu'il change ; « Afficher » reste pour un navigateur sans JavaScript. Les filtres en cours sont gardés.
function PagesConnaissance({ f, total }: { f: FiltreEcran; total: number }) {
  const pages = Math.max(1, Math.ceil(total / f.parPage));
  const page = Math.min(f.page, pages);
  return (
    <div className="kc-pages" data-pages-connaissance="">
      <p className="caption secondaire marge-nulle">{CONNAISSANCE.nombre(total)} · {CONNAISSANCE.pages.position(page, pages)}</p>
      {pages > 1 && (
        <nav className="kc-pages-nav" aria-label={CONNAISSANCE.pages.nav}>
          {page > 1 && <Link href={adresseListe(f, page - 1)} className="bouton bouton-secondaire" data-page-precedente="">{CONNAISSANCE.pages.precedente}</Link>}
          {page < pages && <Link href={adresseListe(f, page + 1)} className="bouton bouton-principal" data-page-suivante="">{CONNAISSANCE.pages.suivante}</Link>}
        </nav>
      )}
      <form className="kc-pages-taille" method="get" action="/connaissance">
        {f.recherche !== '' && <input type="hidden" name="q" value={f.recherche} />}
        {f.produitId !== null && <input type="hidden" name="produit" value={f.produitId} />}
        {f.etat !== null && <input type="hidden" name="etat" value={f.etat} />}
        {f.origine !== null && <input type="hidden" name="origine" value={f.origine} />}
        <label className="kc-pages-choix">
          <span className="caption secondaire">{CONNAISSANCE.pages.parPage}</span>
          <ChoixAuto name="par" defaultValue={String(f.parPage)} className="champ champ-filtre">
            {TAILLES_PAGE_CONNAISSANCE.map((n) => <option key={n} value={n}>{n}</option>)}
          </ChoixAuto>
        </label>
        <noscript><button type="submit" className="bouton bouton-secondaire">{CONNAISSANCE.pages.afficher}</button></noscript>
      </form>
    </div>
  );
}
