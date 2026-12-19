// « Base de connaissance » (H12 c et d, lot K5 ; docs/design.md §7) : composants serveur purs, les lectures sont faites par les pages. Mots de
// l'équipe seulement (lib/vocabulaire-connaissance.ts) ; aucun code, aucune empreinte affichée à l'équipe. Les empreintes vont dans un champ caché
// (contrôle de conflit refait côté serveur) et, pour l'administration seule, dans « Détails techniques ».
import Link from 'next/link';
import { EtatVide, Marqueur } from '../lib/affichage.tsx';
import { domaine, extrait, sourcesEnTexte } from '../lib/connaissance.ts';
import { CONNAISSANCE, ETAT_INFORMATION, ETAT_QUESTION, MOTIF_CHANGEMENT, ORIGINE_INFORMATION, RETOUR_CONNAISSANCE } from '../lib/vocabulaire-connaissance.ts';
import { BoutonAction, MessageFocalise } from './conversation-client.tsx';
import { ChampSources } from './champ-sources.tsx';
import { AideFiche } from './aide-fiche.tsx';
import { ChoixProduits } from './choix-produits.tsx';
import type { Information, QuestionEnAttente, VersionInformation } from '../../store/connaissance.ts';
import { etiquetteEffective } from '../../core/connaissance-controle.ts';
import type { Source } from '../../core/connaissance-controle.ts';

export function RetourConnaissance({ code }: { code: string | null }) {
  const r = code === null ? undefined : RETOUR_CONNAISSANCE[code];
  if (r === undefined) return null;
  return <MessageFocalise className={`message-etat ${r.erreur ? 'etat-attention' : 'etat-envoi'}`} attributs={{ 'data-retour-connaissance': code! }}>{r.texte}</MessageFocalise>;
}

export const MarqueurEtat = ({ e }: { e: Information }) => <Marqueur famille={ETAT_INFORMATION[e.etat].famille}>{ETAT_INFORMATION[e.etat].libelle}</Marqueur>;

// Marqueurs d'une information, après son état : santé, fiche changée, produit retiré.
export function MarqueursInformation({ e }: { e: Information }) {
  return (
    <span className="intentions">
      <MarqueurEtat e={e} />
      {e.etiquette === 'service' ? <Marqueur famille="etat-envoi">{CONNAISSANCE.etiquette.marqueurService}</Marqueur>
        : e.etiquette === 'equipe' ? <Marqueur famille="etat-echec">{CONNAISSANCE.etiquette.marqueurEquipe}</Marqueur>
          : e.sensible && <Marqueur famille="etat-echec">{CONNAISSANCE.sensible}</Marqueur>}
      {e.ficheChangeeLe !== null && <Marqueur famille="etat-attention">{CONNAISSANCE.ficheChangee}</Marqueur>}
      {e.produitRetireLe !== null && <Marqueur famille="etat-clos">{CONNAISSANCE.retire}</Marqueur>}
    </span>
  );
}

// Qui répond avec cette information (ETIQ-FICHE-1218) : deux choix, le choix en vigueur marqué (aria-pressed, fond vert pâle : tour 2 de la flotte,
// un seul bouton principal par écran, et ce n'était pas une action). Sans choix de l'équipe,
// la lecture automatique (santé détectée : l'équipe) est montrée comme choix en vigueur, avec sa phrase.
export function ChoixEtiquette({ e, action }: { e: Information; action: (f: FormData) => Promise<void> }) {
  const effective = etiquetteEffective(e);
  const aide = e.etiquette === null && e.sensible ? CONNAISSANCE.etiquette.aideAuto
    : effective === 'service' ? CONNAISSANCE.etiquette.aideService : CONNAISSANCE.etiquette.aideEquipe;
  return (
    <form action={action} className="kc-etiquette" aria-labelledby="kc-etiquette-titre" data-etiquette={effective}>
      <input type="hidden" name="id" value={e.id} />
      <input type="hidden" name="empreinte" value={e.empreinte} />
      <input type="hidden" name="version_vue" value={e.version} />
      <p id="kc-etiquette-titre" className="fort marge-nulle">{CONNAISSANCE.etiquette.titre}</p>
      <span className="kc-etiquette-choix">
        {(['service', 'equipe'] as const).map((v) => (
          <button key={v} type="submit" name="etiquette" value={v} aria-pressed={effective === v}
            className="bouton bouton-secondaire">{CONNAISSANCE.etiquette[v]}</button>
        ))}
      </span>
      <span className="caption secondaire">{aide}{effective === 'service' && e.etat !== 'verifiee' ? ` ${CONNAISSANCE.etiquette.aVerifier}` : ''}</span>
    </form>
  );
}

export const origineEnMots = (e: Information): string => `${ORIGINE_INFORMATION[e.origine]}${e.questionId !== null ? `, ${CONNAISSANCE.nee}` : ''}`;

export function CartesMesure({ c }: { c: { ajouteesSemaine: number; aVerifier: number; verifiees: number; questionsSansReponse: number } | null }) {
  const valeur = (n: number | undefined) => (c === null ? '?' : String(n));
  const cartes: [string, number | undefined][] = [
    [CONNAISSANCE.mesures.ajoutees, c?.ajouteesSemaine], [CONNAISSANCE.mesures.aVerifier, c?.aVerifier],
    [CONNAISSANCE.mesures.verifiees, c?.verifiees], [CONNAISSANCE.mesures.questions, c?.questionsSansReponse],
  ];
  return (
    <div className="cartes cartes-mesure kc-mesures">
      {cartes.map(([libelle, n]) => (
        <div key={libelle} className="carte carte-synthese">
          <p className="carte-libelle">{libelle}</p>
          <span className="valeur">{valeur(n)}</span>
        </div>
      ))}
    </div>
  );
}

// Ajouts récents : la plus récente en tête ; question type, produit, origine, « ajoutée … par … ».
export function AjoutsRecents({ lignes, quand, qui }: { lignes: readonly Information[]; quand: (d: Date) => string; qui: (auteur: string) => string }) {
  if (lignes.length === 0) return <EtatVide variante="ligne">{CONNAISSANCE.semaineVide}</EtatVide>;
  return (
    <ul className="kc-recents">
      {lignes.map((e) => (
        <li key={e.id} className="carte kc-recent" data-information={e.id}>
          <Link href={`/connaissance/${e.id}`} className="fort">{e.question}</Link>
          <span className="secondaire">{e.produitTitre ?? CONNAISSANCE.sansProduit}</span>
          <span className="kc-ligne-meta">
            <MarqueurEtat e={e} />
            <span className="caption secondaire">{origineEnMots(e)}, {CONNAISSANCE.ajouteeLe(quand(e.creeLe), qui(e.creePar))}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

// `lot` : identifiant du formulaire « Vérifier les informations cochées » ; chaque information « À vérifier » porte sa case (id, version vue, empreinte).
export function TableauInformations({ lignes, quand, lot }: { lignes: readonly Information[]; quand: (d: Date) => string; lot?: string }) {
  return (
    <div className="tableau-cadre">
      <table className="kc-tableau" aria-label={CONNAISSANCE.toutes}>
        <thead>
          <tr>
            {lot !== undefined && <th scope="col"><span className="masque">{CONNAISSANCE.verifier}</span></th>}
            <th scope="col">{CONNAISSANCE.colonnes.question}</th>
            <th scope="col">{CONNAISSANCE.colonnes.produit}</th>
            <th scope="col">{CONNAISSANCE.colonnes.reponse}</th>
            <th scope="col">{CONNAISSANCE.colonnes.etat}</th>
            <th scope="col">{CONNAISSANCE.colonnes.date}</th>
          </tr>
        </thead>
        <tbody>
          {lignes.map((e) => (
            <tr key={e.id} data-information={e.id}>
              {lot !== undefined && (
                <td className="kc-case">
                  {e.etat === 'proposee' && <input type="checkbox" form={lot} name="choix" value={`${e.id}.${e.version}.${e.empreinte}`} aria-label={CONNAISSANCE.choisir(e.question)} />}
                </td>
              )}
              <td className="kc-question"><Link href={`/connaissance/${e.id}`} className="fort">{e.question}</Link></td>
              <td data-libelle={CONNAISSANCE.colonnes.produit}>{e.produitTitre ?? <span className="vide">{CONNAISSANCE.sansProduit}</span>}</td>
              <td className="kc-extrait">{extrait(e.reponse)}<span className="caption secondaire kc-source">{origineEnMots(e)}</span></td>
              <td><MarqueursInformation e={e} /></td>
              <td className="kc-date">{quand(e.creeLe)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function QuestionsSansReponse({ questions, titres }: { questions: readonly QuestionEnAttente[] | null; titres: ReadonlyMap<number, string> }) {
  if (questions === null) return <EtatVide variante="ligne">{CONNAISSANCE.indisponible}</EtatVide>;
  if (questions.length === 0) return <EtatVide variante="ligne">{CONNAISSANCE.questionsVide}</EtatVide>;
  return (
    <ul className="kc-questions">
      {questions.map((q) => (
        <li key={q.id} className="carte kc-question-attente" data-question={q.id}>
          <span className="fort">{q.question}</span>
          <span className="kc-ligne-meta">
            {q.produitId !== null && titres.has(q.produitId) && <span className="secondaire">{titres.get(q.produitId)}</span>}
            <span className="caption secondaire">{CONNAISSANCE.demandes(Math.max(1, q.demandes))}, {ETAT_QUESTION[q.etat]}</span>
          </span>
          <Link href={`/connaissance/nouvelle?question=${q.id}`} className="bouton bouton-secondaire">{CONNAISSANCE.repondreMoiMeme}</Link>
        </li>
      ))}
    </ul>
  );
}

// Formulaire d'une information (nouvelle ou existante). Champs de 40 px, réponse en zone de texte, produit sur la liste des produits connus.
export function FormulaireInformation({ action, valeurs, produits, cache, libelle, produitFixe, plusieurs = false, secondaire = false }: {
  action: (f: FormData) => Promise<void>;
  valeurs: { sujet: string; question: string; reponse: string; produitId: number | null; sources: readonly Source[] };
  produits: readonly { produitId: number; titre: string }[];
  cache: Record<string, string>;
  libelle: string;
  produitFixe?: string | null; // fiche Shopify : le produit ne se change pas
  plusieurs?: boolean; // nouvelle information : plusieurs produits, une information par produit
  secondaire?: boolean; // fiche à vérifier : « Vérifier » est le bouton principal de l'écran, « Enregistrer » passe en secondaire
}) {
  return (
    <form action={action} className="formulaire kc-formulaire">
      {Object.entries(cache).map(([n, v]) => <input key={n} type="hidden" name={n} value={v} />)}
      <label className="champ-etiquete">
        <span className="fort">{CONNAISSANCE.formulaire.question}</span>
        <input className="champ" name="question" required maxLength={300} defaultValue={valeurs.question} aria-describedby="aide-question" />
        <span id="aide-question" className="caption secondaire">{CONNAISSANCE.formulaire.questionAide}</span>
      </label>
      <label className="champ-etiquete">
        <span className="fort">{CONNAISSANCE.formulaire.reponse}</span>
        <textarea className="champ kc-zone" name="reponse" required maxLength={2000} rows={6} defaultValue={valeurs.reponse} aria-describedby="aide-reponse" />
        <span id="aide-reponse" className="caption secondaire">{CONNAISSANCE.formulaire.reponseAide}</span>
      </label>
      <AideFiche produit={produitFixe ?? null} />
      <div className="kc-deux">
        {produitFixe === undefined ? (
          <ChoixProduits produits={produits} plusieurs={plusieurs} initiaux={valeurs.produitId === null ? [] : [valeurs.produitId]}
            libelle={plusieurs ? CONNAISSANCE.formulaire.produits : CONNAISSANCE.formulaire.produit} aucun={CONNAISSANCE.formulaire.aucunProduit}
            aide={plusieurs ? CONNAISSANCE.formulaire.produitsAide : undefined} />
        ) : (
          <div className="champ-etiquete"><span className="fort">{CONNAISSANCE.formulaire.produit}</span><span>{produitFixe ?? CONNAISSANCE.sansProduit}</span></div>
        )}
        <label className="champ-etiquete">
          <span className="fort">{CONNAISSANCE.formulaire.sujet}</span>
          <input className="champ" name="sujet" maxLength={120} defaultValue={valeurs.sujet} aria-describedby="aide-sujet" />
          <span id="aide-sujet" className="caption secondaire">{CONNAISSANCE.formulaire.sujetAide}</span>
        </label>
      </div>
      <label className="champ-etiquete">
        <span className="fort">{CONNAISSANCE.formulaire.sources}</span>
        <ChampSources defaut={sourcesEnTexte(valeurs.sources)} aide="aide-sources" />
        <span id="aide-sources" className="caption secondaire">{CONNAISSANCE.formulaire.sourcesAide}</span>
      </label>
      {/* Grisé pendant l'envoi : un double clic ne crée pas deux informations (revue adverse du lot K ; le serveur le refuse aussi). */}
      <BoutonAction className={`bouton ${secondaire ? 'bouton-secondaire' : 'bouton-principal'}`}>{libelle}</BoutonAction>
    </form>
  );
}

export function SourcesInformation({ sources }: { sources: readonly Source[] }) {
  if (sources.length === 0) return <p className="secondaire marge-nulle">{CONNAISSANCE.sansSource}</p>;
  return (
    <ul className="kc-sources">
      {sources.map((s, i) => (
        <li key={i}>
          {s.url === null ? <span>{s.titre}</span> : <a href={s.url} target="_blank" rel="noopener noreferrer">{domaine(s.url)}</a>}
          {s.url !== null && s.titre !== domaine(s.url) && <span className="caption secondaire"> {s.titre}</span>}
        </li>
      ))}
    </ul>
  );
}

// Changements : qui et quand, motif en mots, version en vigueur marquée, « Revenir à cette version » sur les autres.
export function HistoriqueInformation({ versions, actuelle, quand, qui, revenir, empreinte }: {
  versions: readonly VersionInformation[]; actuelle: number; quand: (d: Date) => string; qui: (a: string) => string;
  revenir: (f: FormData) => Promise<void>; empreinte: string;
}) {
  // La version vue part avec chaque geste : un changement fait entre-temps par une autre personne (même un écart) refuse le retour.
  const anciennes = versions.some((v) => v.version !== actuelle);
  return (
    <>
    <ol className="kc-versions">
      {versions.map((v) => (
        <li key={v.version} className="carte kc-version" data-version={v.version} data-active={v.version === actuelle ? 'oui' : 'non'}>
          <span className="kc-ligne-meta">
            <span className="fort">{v.motif === 'etiquette' && v.etiquette !== null ? (v.etiquette === 'service' ? CONNAISSANCE.etiquette.marqueurService : CONNAISSANCE.etiquette.marqueurEquipe) : MOTIF_CHANGEMENT[v.motif] ?? v.motif}</span>
            <span className="secondaire">{quand(v.le)}, {qui(v.auteur)}</span>
            {v.version === actuelle && <Marqueur famille="etat-envoi">{CONNAISSANCE.enVigueur}</Marqueur>}
          </span>
          {v.version !== actuelle && (
            <details className="kc-version-texte">
              <summary>{v.question}</summary>
              <p className="marge-nulle">{v.reponse}</p>
              <form action={revenir}>
                <input type="hidden" name="id" value={v.entreeId} />
                <input type="hidden" name="version" value={v.version} />
                <input type="hidden" name="empreinte" value={empreinte} />
                <input type="hidden" name="version_vue" value={actuelle} />
                <BoutonAction className="bouton bouton-secondaire" decrit="aide-revenir">{CONNAISSANCE.revenir}</BoutonAction>
              </form>
            </details>
          )}
        </li>
      ))}
    </ol>
    {anciennes && <p className="caption secondaire" id="aide-revenir">{CONNAISSANCE.revenirAide}</p>}
    </>
  );
}
