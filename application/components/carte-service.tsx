// Cartes « Le service aurait… » (page d'une demande) : une par réponse de l'équipe, qui montre ce que le service aurait fait juste avant elle (réponse
// ou réclamation rendue, ou « il vous l'aurait laissée »), pourquoi, ce qu'il a vérifié, et le geste d'avis de l'équipe. Composant serveur, sans script :
// l'avis est un formulaire vers la server action (app/(app)/dossiers/[id]/commandes-avis.ts). Le texte rendu est une conversation : il porte
// `data-texte-cliente` comme les messages du fil (la garde des mots ne le lit pas comme vocabulaire de l'application). Une variable non lue reste
// visible : jamais un texte inventé.
import 'server-only';
import type { ReactNode } from 'react';
import { CARTE, REFUS_AVIS, REFUS_AVIS_INCONNU, AVIS_ISSUES, TYPES_EQUIPE } from '../lib/vocabulaire-simulations.ts';
import type { CarteVue, Geste, SegmentRendu } from '../lib/simulation-carte.ts';
import { quand } from '../lib/demandes.ts';
import { Section } from '../lib/affichage.tsx';
import { CODES_REPONSE_ATTENDUE, CODES_TICKET_ATTENDU } from '../../store/schema-simulations.ts';
import { donnerAvis } from '../app/(app)/dossiers/[id]/commandes-avis.ts';

function Segments({ segments }: { segments: SegmentRendu[] }) {
  return (
    <>
      {segments.map((s, i) => ('variable' in s
        ? <span key={i} className="dm-service-variable" data-variable-non-lue={s.valeur === null ? '' : undefined}>{s.valeur ?? `${s.libelle} : ${CARTE.nonLue}`}</span>
        : <span key={i}>{s.texte}</span>))}
    </>
  );
}

function TexteGeste({ g }: { g: Geste }) {
  if (g.illisible) return <p className="secondaire marge-nulle">{CARTE.modeleIllisible}</p>;
  if (g.texte === null) return null;
  return (
    <div className="dm-service-texte">
      <p className="caption secondaire">{CARTE.texteRendu}</p>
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

function Avis({ c, dossierId }: { c: CarteVue; dossierId: number }) {
  const mon = c.avis.mon;
  return (
    <div className="dm-service-avis" data-avis={mon?.verdict ?? 'aucun'}>
      <h4 className="dm-etiquette">{CARTE.avis}</h4>
      {mon !== null && <p className="secondaire marge-nulle">{CARTE.avisVotre[mon.verdict]} {CARTE.modifiable}</p>}
      {c.avis.autres > 0 && <p className="caption secondaire marge-nulle">{CARTE.autresAvis(c.avis.autres)}</p>}
      <form action={donnerAvis}>
        <input type="hidden" name="dossier" value={dossierId} />
        <input type="hidden" name="genre" value={c.genre} />
        <input type="hidden" name="id" value={c.id} />
        <div className="dm-service-boutons">
          <button type="submit" name="verdict" value="juste" formNoValidate className="bouton bouton-secondaire">{CARTE.juste}</button>
        </div>
        <details className="dm-service-corriger" open={mon?.verdict === 'a_corriger'}>
          <summary>{CARTE.aCorriger}</summary>
          <label className="champ-etiquete"><span className="caption-mono secondaire">{CARTE.quAuraitIlFallu}</span>
            <select name="attendu" className="champ" defaultValue={mon?.attendu ?? ''}>
              <option value="">{CARTE.choisir}</option>
              <optgroup label={CARTE.groupeReponses}>{CODES_REPONSE_ATTENDUE.map((k) => <option key={k} value={k}>{TYPES_EQUIPE[k]}</option>)}</optgroup>
              <optgroup label={CARTE.groupeReclamations}>{CODES_TICKET_ATTENDU.map((k) => <option key={k} value={k}>{TYPES_EQUIPE[k]}</option>)}</optgroup>
              <optgroup label={CARTE.groupeAutre}><option value="laisser">{TYPES_EQUIPE.laisser}</option><option value="rien">{TYPES_EQUIPE.rien}</option></optgroup>
            </select>
          </label>
          <label className="champ-etiquete"><span className="caption-mono secondaire">{CARTE.noteLibelle}</span>
            <input type="text" name="note" className="champ" maxLength={280} defaultValue={mon?.note ?? ''} autoComplete="off" />
          </label>
          <div className="dm-service-boutons">
            <button type="submit" name="verdict" value="a_corriger" className="bouton bouton-secondaire">{CARTE.envoyerCorrection}</button>
          </div>
        </details>
      </form>
    </div>
  );
}

function Carte({ c, dossierId, maintenant }: { c: CarteVue; dossierId: number; maintenant: Date }) {
  return (
    <article className="dm-service-carte" id={c.cle} data-carte-service={c.genre} data-laissee={c.laissee ? '' : undefined}>
      <header className="dm-service-tete">
        <h3 className="dm-etiquette">{c.titre}</h3>
        {c.rangPhrase !== null && <span className="caption secondaire">{c.rangPhrase}</span>}
        <span className="caption secondaire">{quand(c.le, maintenant)}</span>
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
      {c.relance !== null && <p className="secondaire marge-nulle">{c.relance}</p>}
      <Liste titre={CARTE.pourquoi} lignes={c.pourquoi} />
      {c.arret !== null && <p className="secondaire marge-nulle"><strong>{CARTE.arret} : </strong>{c.arret}</p>}
      <Liste titre={CARTE.faits} lignes={c.faits} />
      <p className="caption secondaire marge-nulle">{CARTE.faitsNonLus}</p>
      <p className="caption secondaire marge-nulle">{c.sortie}</p>
      {c.comparaison !== null && <p className="secondaire marge-nulle" data-comparaison><strong>{CARTE.comparaison} : </strong>{c.comparaison}</p>}
      <Avis c={c} dossierId={dossierId} />
    </article>
  );
}

// `retour` : message de la dernière action d'avis (`avis=` ou `avis_refus=` dans l'adresse), en mots.
export function CartesService({ cartes, dossierId, maintenant, retour }: { cartes: CarteVue[]; dossierId: number; maintenant: Date; retour: { issue: string | null; refus: string | null } }): ReactNode {
  if (cartes.length === 0) return null;
  const message = retour.refus !== null ? (Object.hasOwn(REFUS_AVIS, retour.refus) ? REFUS_AVIS[retour.refus]! : REFUS_AVIS_INCONNU)
    : retour.issue !== null && Object.hasOwn(AVIS_ISSUES, retour.issue) ? AVIS_ISSUES[retour.issue]! : null;
  return (
    <Section titre={CARTE.titre} id="service">
      <div className="dm-service">
        <p className="secondaire marge-nulle">{CARTE.introduction}</p>
        {message !== null && <p className={`message-etat ${retour.refus !== null ? 'etat-attention' : 'etat-envoi'}`} role={retour.refus !== null ? 'alert' : 'status'}>{message}</p>}
        {cartes.map((c) => <Carte key={c.cle} c={c} dossierId={dossierId} maintenant={maintenant} />)}
      </div>
    </Section>
  );
}
