// Cartes « Le service aurait… » (page d'une demande) : une par réponse de l'équipe, qui montre ce que le service aurait fait juste avant elle (réponse
// ou réclamation rendue, ou « il vous l'aurait laissée »), pourquoi, ce qu'il a vérifié, et le geste d'avis de l'équipe. Composant serveur, sans script :
// l'avis est un formulaire vers la server action (app/(app)/dossiers/[id]/commandes-avis.ts). Le texte rendu est une conversation : il porte
// `data-texte-cliente` comme les messages du fil (la garde des mots ne le lit pas comme vocabulaire de l'application). Une variable non lue reste
// visible : jamais un texte inventé.
import 'server-only';
import type { ReactNode } from 'react';
import { CARTE, REFUS_AVIS, REFUS_AVIS_INCONNU, AVIS_ISSUES, TYPES_EQUIPE } from '../lib/vocabulaire-simulations.ts';
import type { CarteVue, Geste, RetourAvis, SegmentRendu } from '../lib/simulation-carte.ts';
import { quand, quandCourt } from '../lib/demandes.ts';
import { Marqueur, Section } from '../lib/affichage.tsx';
import { indexRupture } from '../lib/suivi.ts';
import { insecables } from '../lib/typographie.ts';
import { CORRECTION, FRISE } from '../lib/vocabulaire-suivi.ts';
import { CORRECTION_VIDE } from '../lib/correction-vue.ts';
import type { CorrectionVue } from '../lib/correction-vue.ts';
import { EtapeFrise } from './frise-etapes.tsx';
import { CODES_REPONSE_ATTENDUE, CODES_TICKET_ATTENDU, TEXTE_CONSIGNE_MAX } from '../../store/schema-simulations.ts';
import { donnerAvis } from '../app/(app)/dossiers/[id]/commandes-avis.ts';

function Segments({ segments }: { segments: SegmentRendu[] }) {
  return (
    <>
      {segments.map((s, i) => ('variable' in s
        // Pastille d'alerte réservée à la variable non lue (data-variable-non-lue) ; une valeur lue reste du texte simple.
        ? <span key={i} className="dm-service-variable" data-variable-non-lue={s.valeur === null ? '' : undefined}>{s.valeur ?? (s.libelle === '' ? CARTE.nonLue : `${s.libelle} : ${CARTE.nonLue}`)}</span>
        : <span key={i}>{insecables(s.texte)}</span>))}
    </>
  );
}

function TexteGeste({ g }: { g: Geste }) {
  if (g.illisible) return <p className="secondaire marge-nulle">{CARTE.modeleIllisible}</p>;
  if (g.texte === null) return null;
  return (
    <div className="dm-service-texte">
      <p className="caption secondaire">{g.titreTexte}</p>
      {g.texte.objet !== null && <p data-texte-cliente=""><strong>{CARTE.objet} : </strong><Segments segments={g.texte.objet} /></p>}
      <p data-texte-cliente=""><Segments segments={g.texte.corps} /></p>
      {g.texte.pieces.map((p) => <p key={p} className="caption secondaire">{p}</p>)}
    </div>
  );
}

const Liste = ({ titre, lignes }: { titre: string; lignes: string[] }) => (lignes.length === 0 ? null : (
  <div>
    <h4 className="dm-etiquette">{titre}</h4>
    <ul className="dm-service-liste">{lignes.map((l) => <li key={l}>{l}</li>)}</ul>
  </div>
));

// Lot S2 : la correction enregistrée de la personne, et où elle en est. Marqueur neutre (famille « ombre ») : un état d'attente, pas un verdict ; seul le
// rejeu (lot suivant) pourra la faire agir. Une étape mise de côté par sécurité ne propose rien : la phrase le dit.
function Correction({ corr }: { corr: CorrectionVue }) {
  if (corr.etat === null) return null;
  return (
    <div className="sv-correction" data-correction={corr.etat}>
      <p className="sv-correction-tete marge-nulle">
        <span className="fort">{CORRECTION.enregistree}</span>
        <Marqueur famille={corr.etat === 'gardee' ? 'etat-clos' : 'etat-ombre'}>{CORRECTION.etats[corr.etat]}</Marqueur>
      </p>
      {corr.etat === 'gardee'
        ? <p className="secondaire marge-nulle">{CORRECTION.securite}</p>
        : (
          <>
            {corr.proposition !== null && (
              <p className="marge-nulle"><span className="caption secondaire sv-correction-etiquette">{CORRECTION.propose}</span>{corr.proposition}</p>
            )}
            <p className="caption secondaire marge-nulle">{CORRECTION.attente} {CORRECTION.limites}</p>
          </>
        )}
    </div>
  );
}

// Le message de la dernière action d'avis est rendu DANS la carte visée, au-dessus de « Votre avis » (ancre avis-<carte>, sous la barre collante) ; un
// refus de correction rouvre la correction avec ce qu'il aurait fallu faire (liste fermée, relu de l'adresse), jamais le texte.
function Avis({ c, dossierId, retour }: { c: CarteVue; dossierId: number; retour: RetourAvis }) {
  const mon = c.avis.mon;
  const ici = retour.carte === c.cle;
  const refus = ici && retour.refus !== null ? (Object.hasOwn(REFUS_AVIS, retour.refus) ? REFUS_AVIS[retour.refus]! : REFUS_AVIS_INCONNU) : null;
  const issue = ici && refus === null && retour.issue !== null && Object.hasOwn(AVIS_ISSUES, retour.issue) ? AVIS_ISSUES[retour.issue]! : null;
  const juste = mon?.verdict === 'juste';
  const corr = c.correction ?? CORRECTION_VIDE;
  const correctionRefusee = refus !== null && (retour.refus === 'attendu_invalide' || retour.refus === 'note_invalide' || retour.refus === 'texte_invalide');
  return (
    <div className="dm-service-avis" id={`avis-${c.cle}`} data-avis={mon?.verdict ?? 'aucun'}>
      {refus !== null && <p className="message-etat etat-attention" role="alert">{refus}</p>}
      {issue !== null && <p className="message-etat etat-envoi" role="status">{issue}</p>}
      <h4 className="dm-etiquette">{CARTE.avis}</h4>
      {mon !== null && <p className="secondaire marge-nulle">{CARTE.avisVotre[mon.verdict]} {CARTE.modifiable}</p>}
      {juste && corr.exemple && <p className="caption secondaire marge-nulle" data-exemple-garde="">{CORRECTION.exempleGarde}</p>}
      {mon?.verdict === 'a_corriger' && corr.etat !== null && <Correction corr={corr} />}
      {c.avis.autres > 0 && <p className="caption secondaire marge-nulle">{CARTE.autresAvis(c.avis.autres)}</p>}
      {corr.autres > 0 && <p className="caption secondaire marge-nulle" data-autres-corrections="">{CORRECTION.autres(corr.autres)}</p>}
      <form action={donnerAvis}>
        <input type="hidden" name="dossier" value={dossierId} />
        <input type="hidden" name="genre" value={c.genre} />
        <input type="hidden" name="id" value={c.id} />
        <div className="dm-service-boutons">
          <button type="submit" name="verdict" value="juste" formNoValidate className="bouton bouton-secondaire" aria-pressed={juste} data-choisi={juste ? '' : undefined}>{CARTE.juste}</button>
        </div>
        <details className="dm-service-corriger" open={mon?.verdict === 'a_corriger' || correctionRefusee} data-choisi={mon?.verdict === 'a_corriger' ? '' : undefined}>
          <summary className="bouton bouton-secondaire">{CARTE.aCorriger}</summary>
          <label className="champ-etiquete"><span className="dm-etiquette">{CARTE.quAuraitIlFallu}</span>
            {/* required : « À corriger » sans choix est arrêté par le navigateur, le texte saisi reste ; « C'est juste » a formNoValidate. */}
            <select name="attendu" className="champ" required defaultValue={(correctionRefusee ? retour.attendu : null) ?? mon?.attendu ?? ''}>
              <option value="">{CARTE.choisir}</option>
              <optgroup label={CARTE.groupeReponses}>{CODES_REPONSE_ATTENDUE.map((k) => <option key={k} value={k}>{TYPES_EQUIPE[k]}</option>)}</optgroup>
              <optgroup label={CARTE.groupeReclamations}>{CODES_TICKET_ATTENDU.map((k) => <option key={k} value={k}>{TYPES_EQUIPE[k]}</option>)}</optgroup>
              <optgroup label={CARTE.groupeAutre}><option value="laisser">{TYPES_EQUIPE.laisser}</option><option value="rien">{TYPES_EQUIPE.rien}</option></optgroup>
            </select>
          </label>
          {/* Lot S2 : la phrase de 280 caractères devient « Ce que vous auriez fait à la place » (consigne, 1 000 caractères) ; une ancienne note la préremplit. */}
          <label className="champ-etiquete"><span className="dm-etiquette">{CORRECTION.champTexte}</span>
            <textarea name="texte" className="champ sv-correction-champ" rows={4} maxLength={TEXTE_CONSIGNE_MAX} defaultValue={corr.texte ?? mon?.note ?? ''}
              autoComplete="off" aria-describedby={`aide-texte-${c.cle}`} />
            <span className="caption secondaire" id={`aide-texte-${c.cle}`}>{CORRECTION.aideTexte}</span>
          </label>
          <div className="dm-service-boutons">
            <button type="submit" name="verdict" value="a_corriger" className="bouton bouton-encre" data-envoyer-correction>{CARTE.envoyerCorrection}</button>
          </div>
        </details>
      </form>
    </div>
  );
}

function Carte({ c, dossierId, maintenant, retour, reponse }: { c: CarteVue; dossierId: number; maintenant: Date; retour: RetourAvis; reponse: ReactNode }) {
  return (
    <article className="dm-service-carte" id={c.cle} data-carte-service={c.genre} data-laissee={c.laissee ? '' : undefined}>
      <header className="dm-service-tete">
        <h3 className="dm-etiquette">{c.titre}</h3>
        {c.rangPhrase !== null && <span className="caption secondaire">{c.rangPhrase}</span>}
        {/* Datée par la réponse de l'équipe en face (la carte se place juste avant elle), avec un lien retour vers ce message dans la conversation. */}
        {c.reponseLe !== null
          ? <a className="caption secondaire" href={`#reponse-${c.cle}`} data-lien-reponse>{CARTE.avantVotreReponse(quand(c.reponseLe, maintenant))}</a>
          : <span className="caption secondaire">{quand(c.le, maintenant)}</span>}
      </header>
      <p className="dm-service-action" data-action-service>{c.headline}</p>
      {c.sansReponsesPrecedentes && <p className="caption secondaire marge-nulle" data-sans-reponses-precedentes>{CARTE.sansReponsesPrecedentes}</p>}
      {c.gestesSiAutorise && <p className="caption secondaire marge-nulle">{CARTE.gestesSiAutorise}</p>}
      {c.gestes.map((g, i) => (
        <div key={i}>
          {(i > 0 || c.laissee) && <p className="marge-nulle">{g.phrase}</p>}
          <TexteGeste g={g} />
        </div>
      ))}
      {c.relance !== null && <p className="secondaire marge-nulle" data-non-simule>{c.relance}</p>}
      {c.nonSimule.map((n) => <p key={n} className="secondaire marge-nulle" data-non-simule>{n}</p>)}
      {c.arret !== null && <p className="marge-nulle" data-arret-service><strong>{CARTE.arret} : </strong>{c.arret}</p>}
      {c.manque !== null && <p className="marge-nulle" data-manque-service><strong>{CARTE.manque} : </strong>{c.manque.charAt(0).toLocaleLowerCase('fr-FR') + c.manque.slice(1)}</p>}
      {c.automatiser !== null && <p className="marge-nulle" data-automatiser><strong>{CARTE.automatiser} : </strong>{c.automatiser.charAt(0).toLocaleLowerCase('fr-FR') + c.automatiser.slice(1)}</p>}
      {reponse}
      <p className="marge-nulle" data-chemin><strong>{CARTE.chemin} : </strong>{c.chemin}</p>
      <Liste titre={CARTE.pourquoi} lignes={c.pourquoi} />
      <Liste titre={CARTE.faits} lignes={c.faits} />
      <p className="caption secondaire marge-nulle">{CARTE.faitsNonLus}</p>
      <p className="caption secondaire marge-nulle">{c.sortie}</p>
      {c.comparaison !== null && (
        <div data-comparaison>
          <h4 className="dm-etiquette">{CARTE.comparaison}</h4>
          <dl className="dm-service-comparaison">
            <dt>{CARTE.comparaisonEquipe}</dt><dd>{c.comparaison.equipe}</dd>
            <dt>{CARTE.comparaisonService}</dt><dd>{c.comparaison.service}</dd>
            <dt>{CARTE.comparaisonEcart}</dt><dd>{c.comparaison.ecart}</dd>
          </dl>
          {c.comparaison.controle !== null && <p className="caption" data-controle>{c.comparaison.controle}</p>}
          {/* Lien vers le message de l'équipe dans la conversation (ancre posée par la page), seulement quand cette réponse existe. */}
          {c.reponseLe !== null && <a className="caption dm-lien-carte" href={`#reponse-${c.cle}`} data-lien-enregistrer-reponse>{CARTE.enregistrerReponse}</a>}
        </div>
      )}
      <Avis c={c} dossierId={dossierId} retour={retour} />
    </article>
  );
}

// `retour` : la dernière action d'avis (lib/simulation-carte.ts retourAvis), rendue dans la carte visée.
// `reponseSimulee` : le bouton « Voir la réponse que le service aurait écrite » (lot L3), sous la carte la plus récente ; la page ne le donne que si la décision simulée de la demande
// (lib/simule-base.ts, la règle de l'onglet « Simulé ») est une demande laissée à l'équipe.
// Lot S1 : les cartes deviennent une frise, une étape par carte, son verdict en tête (lib/suivi.ts, posé par la page dans `c.suivi`). Ouvertes : l'étape à
// regarder (la première des pires), celle que vise le retour d'un avis (son ancre est dedans), et toutes quand aucune carte n'a de verdict.
export function CartesService({ cartes, dossierId, maintenant, retour, reponseSimulee = null }: { cartes: CarteVue[]; dossierId: number; maintenant: Date; retour: RetourAvis; reponseSimulee?: ReactNode }): ReactNode {
  if (cartes.length === 0) return null;
  const avecVerdict = cartes.every((c) => c.suivi !== undefined);
  const rupture = avecVerdict ? indexRupture(cartes.map((c) => c.suivi!)) : null;
  return (
    <Section titre={FRISE.titre} id="service" action={<span className="caption secondaire">{FRISE.etapes(cartes.length)}</span>}>
      <div className="dm-service">
        <p className="secondaire marge-nulle">{FRISE.introduction}</p>
        <ol className="sv-frise">
          {cartes.map((c, i) => (
            <EtapeFrise key={c.cle} cle={c.cle} titre={c.rangPhrase ?? FRISE.arrivee} quand={quandCourt(c.le, maintenant)} suivi={c.suivi ?? null}
              ouverte={!avecVerdict || cartes.length === 1 || i === rupture || retour.carte === c.cle}>
              <Carte c={c} dossierId={dossierId} maintenant={maintenant} retour={retour} reponse={i === cartes.length - 1 ? reponseSimulee : null} />
            </EtapeFrise>
          ))}
        </ol>
      </div>
    </Section>
  );
}
