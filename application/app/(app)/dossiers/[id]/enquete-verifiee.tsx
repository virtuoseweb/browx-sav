// Lot D1 (docs/ux-equipe.md §3.3 et §5, docs/agent-ia.md brique 1 et lot 4) : blocs ajoutés à la page d'une demande, gardés hors de
// vue-equipe.tsx pour une fusion simple avec les lots parallèles.
// - EnqueteVerifiee : en tête du panneau « Ce que j'ai vérifié », l'enquête du passage en mots d'équipe (lib/enquete-equipe.ts). La page ne
//   le rend que si l'enquête est ouverte, présente et sur la dernière décision ; aucun code n'entre dans le HTML ni dans les clés React.
// - EnqueteBrute : la même enquête en codes, pour l'administration seule, dans les Détails techniques (rendue côté serveur pour elle seule).
// - DemanderSurLaDemande : « Demander à l'agent » en portée `demande`, sous Répondre. La page ne le rend que si l'agent est ouvert (réglage
//   `agent_actif`, lu comme la barre du haut) : coupé, ni titre ni champ. Bouton secondaire : « Envoyer » reste la seule action à l'encre.
import 'server-only';
import { DemanderAgent } from '../../../../components/demander-agent.tsx';
import { Section, dateParis } from '../../../../lib/affichage.tsx';
import { lignesEnquete } from '../../../../lib/enquete-equipe.ts';
import type { EnqueteEquipe, LectureEnquete } from '../../../../lib/enquete-equipe.ts';
import { DEMANDER_DEMANDE, ENQUETE_EQUIPE } from '../../../../lib/vocabulaire-equipe.ts';

export function EnqueteVerifiee({ e }: { e: EnqueteEquipe }) {
  const l = lignesEnquete(e);
  return (
    <div className="dm-enquete" role="group" aria-label={ENQUETE_EQUIPE.region} data-enquete="">
      <p className="dm-enquete-etat">
        {e.aConfirmer ? <>{e.etat}, <span className="dm-enquete-confirmer">{ENQUETE_EQUIPE.aConfirmer}</span></> : l.etat}
      </p>
      {l.faits.length > 0 && (
        <ul className="dm-enquete-faits">
          {l.faits.map((f, i) => <li key={i}>{f}</li>)}
        </ul>
      )}
      {l.action !== null && <p className="dm-enquete-action">{l.action}</p>}
      {l.modele !== null && <p className="dm-enquete-modele">{l.modele}</p>}
      <p className="caption secondaire dm-enquete-heure"><time dateTime={e.luLe.toISOString()}>{l.verifie}</time></p>
    </div>
  );
}

// Administration : les codes bruts de la dernière enquête, même périmée ou coupée (c'est un détail technique), avec la raison de son absence
// côté équipe.
export function EnqueteBrute({ lecture }: { lecture: LectureEnquete | null }) {
  if (lecture === null) {
    return <Section titre="Enquête" id="titre-enquete-codes"><p className="secondaire marge-nulle">Lecture de l&apos;enquête en échec : rien n&apos;est montré à l&apos;équipe.</p></Section>;
  }
  const e = lecture.enquete;
  if (e === null) return null;
  const courante = e.decisionId === lecture.derniereDecisionId;
  const raison = !lecture.active ? 'interrupteur enquete_active coupé : rien n\'est montré à l\'équipe'
    : !courante ? `périmée : décision n° ${lecture.derniereDecisionId ?? '?'} plus récente, rien n'est montré à l'équipe`
    : lecture.traitee ? 'montrée à l\'équipe sans action ni réponse type : demande close ou réglée' : 'montrée à l\'équipe';
  return (
    <Section titre="Enquête" id="titre-enquete-codes" action={<span className="secondaire">{raison}</span>}>
      <dl className="paires-ligne carte" aria-label="Enquête en codes" data-enquete-codes="">
        <div><dt>État</dt><dd className="code">{e.etat}</dd></div>
        <div><dt>Prochaine action</dt><dd className="code">{e.prochaineAction}</dd></div>
        <div><dt>Modèle conseillé</dt><dd className="code">{e.modeleConseille}</dd></div>
        <div><dt>Confiance</dt><dd className="code">{e.confiance} / 100</dd></div>
        <div><dt>Version</dt><dd className="code">{e.version}</dd></div>
        <div><dt>Décision</dt><dd className="code">n° {e.decisionId}</dd></div>
        <div><dt>Lue le</dt><dd className="code">{dateParis(e.luLe)}</dd></div>
        <div><dt>Faits</dt><dd className="code">{e.faits.join(', ')}</dd></div>
      </dl>
    </Section>
  );
}

export function DemanderSurLaDemande({ dossierId }: { dossierId: number }) {
  return (
    <section className="dm-demander" aria-labelledby="titre-demander">
      <h2 id="titre-demander" className="dm-demander-titre">{DEMANDER_DEMANDE.titre}</h2>
      <p className="secondaire marge-nulle">{DEMANDER_DEMANDE.phrase}</p>
      <DemanderAgent portee="demande" dossierId={dossierId} actif bouton="secondaire" />
    </section>
  );
}
