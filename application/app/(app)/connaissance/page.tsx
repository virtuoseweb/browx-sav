// « Base de connaissance » (H12 c et d, lot K5 ; conception connaissance.md §6.1, docs/ux-equipe.md). Page de l'équipe : mesures, ajouts de la
// semaine, questions sans réponse, puis toutes les informations filtrées. Lecture seule ici ; les gestes passent par commandes-connaissance.ts.
// Une lecture en échec se dit (« n'a pas pu être lu »), jamais une liste vide trompeuse.
import Link from 'next/link';
import { EnTete, EtatVide, Pagination, Section } from '../../../lib/affichage.tsx';
import { auth } from '../../../auth.ts';
import { ReglagesEcran } from '../../../components/reglages-ecran.tsx';
import { base } from '../../../lib/base.ts';
import { quand } from '../../../lib/demandes.ts';
import { adresseListe, codeRetour, filtreActif, filtreDeParametres, motsDeRecherche, PAR_PAGE_CONNAISSANCE, parQui } from '../../../lib/connaissance.ts';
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
    limite: PAR_PAGE_CONNAISSANCE, decalage: (f.page - 1) * PAR_PAGE_CONNAISSANCE,
  }, motsDeRecherche(f.recherche)).catch(() => null);
  const titres = new Map(produits.map((x) => [x.produitId, x.titre]));
  const date = (d: Date) => quand(d, maintenant);
  const qui = (a: string) => parQui(a, moi);
  const vide = chiffres !== null && liste !== null && liste.total === 0 && !filtreActif(f) && (questions?.length ?? 0) === 0;
  const ajouter = <Link href="/connaissance/nouvelle" className="bouton bouton-principal">{CONNAISSANCE.ajouter}</Link>;
  return (
    <>
      <EnTete titre={CONNAISSANCE.titre} phrase={CONNAISSANCE.intro} actions={ajouter} />
      <ReglagesEcran ecran="connaissance" q={p} />
      <RetourConnaissance code={codeRetour(p.info)} />
      {vide ? <EtatVide action={ajouter}>{CONNAISSANCE.vide}</EtatVide> : (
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
            {liste !== null && liste.total > 0 && <p className="caption secondaire marge-nulle">{CONNAISSANCE.nombre(liste.total)}</p>}
            {liste !== null && (
              <Pagination premiere={f.page > 1 ? adresseListe(f, 1) : null} suivante={f.page * PAR_PAGE_CONNAISSANCE < liste.total ? adresseListe(f, f.page + 1) : null} />
            )}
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
