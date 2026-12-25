// Synthèse d'une tournée (SYNTHESE-TOURNEE-1224) : rendu pur, sans lecture. Dans l'ordre : les chiffres, ce qui attend un accord (remboursements, actions,
// réclamations), les demandes qui attendent l'équipe avec ce qu'il faut faire, celles que le service a traitées, celles qui ont avancé depuis.
// Mots : lib/vocabulaire-synthese.ts. Aucune action ici : chaque ligne ouvre l'écran où l'on valide ou répond.
import Link from 'next/link';
import type { Validation } from '../lib/synthese-base.ts';
import type { LigneSynthese, SyntheseComposee } from '../lib/synthese.ts';
import { EnTete, EtatVide, Marqueur } from '../lib/affichage.tsx';
import { nomDuLien } from '../lib/journal.ts';
import { GROUPES_DEMANDES } from '../lib/vocabulaire-equipe.ts';
import { SYNTHESE } from '../lib/vocabulaire-synthese.ts';
import { MarqueurUrgente } from './marqueur-etat.tsx';

export type Noms = ReadonlyMap<number, string | null>;
export interface ProprietesSynthese {
  synthese: SyntheseComposee | null; // null : lecture impossible, ou aucune tournée (vide)
  vide: boolean;
  titre: string | null; // « Tournée du jeudi 24 décembre, 19 h 35 »
  echec: boolean;
  avis: string | null;
  precedente: string | null;
  suivante: string | null;
  derniere: string | null;
  validations: readonly Validation[] | null; // null : lecture impossible
  sujets: ReadonlyMap<number, string | null>;
  maintenant: Date;
  noms?: Noms; // absent pendant la lecture
}

export function ChiffresSynthese({ s }: { s: SyntheseComposee }) {
  return (
    <ul className="sy-chiffres" data-synthese="chiffres">
      <li>{SYNTHESE.demandes(s.demandes)}</li>
      <li>{SYNTHESE.reponses(s.reponses)}</li>
      {s.ouvertes > 0 && <li>{SYNTHESE.ouvertes(s.ouvertes)}</li>}
      <li className="fort">{SYNTHESE.aVous(s.aVous.length)}{s.reclamations > 0 && `, ${SYNTHESE.reclamations(s.reclamations)}`}</li>
    </ul>
  );
}

const jours = (depuis: Date, maintenant: Date): number => Math.max(0, Math.floor((maintenant.getTime() - depuis.getTime()) / 86_400_000));

function AValider({ validations, sujets, noms, maintenant }: Pick<ProprietesSynthese, 'validations' | 'sujets' | 'noms' | 'maintenant'>) {
  return (
    <section className="section" aria-labelledby="sy-valider" data-section="valider">
      <h2 id="sy-valider" className="display-sm">{SYNTHESE.titreValider}</h2>
      <p className="secondaire sy-aide">{SYNTHESE.aideValider}</p>
      {validations === null && <p className="message-etat etat-echec" role="alert">{SYNTHESE.validerIllisible}</p>}
      {validations?.length === 0 && <EtatVide variante="ligne">{SYNTHESE.rienAValider}</EtatVide>}
      {validations !== null && validations.length > 0 && (
        <ul className="sy-liste">
          {validations.map((v) => (
            <li key={v.cle} className="sy-validation" data-validation={v.genre}>
              <div className="sy-corps">
                <p className="fort">{v.texte}</p>
                <p className="secondaire">{nomDuLien(noms?.get(v.dossier) ?? null, sujets.get(v.dossier) ?? null)}{v.commande !== null && `, commande ${v.commande}`}, {SYNTHESE.depuis(jours(v.depuis, maintenant))}</p>
              </div>
              <Link href={v.href} className="sy-lien">{v.href === '/remboursements' ? SYNTHESE.voirFiche : SYNTHESE.voirDemande}</Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// Ce que le service a écrit, ou pourquoi rien n'est parti ; null quand il a seulement ouvert une réclamation (dite à part).
function ecrit(l: LigneSynthese): string | null {
  if (l.reponse !== null) return l.reponse.texte !== null ? SYNTHESE.aRepondu : l.reponse.type !== null ? SYNTHESE.aReponduType(l.reponse.type) : SYNTHESE.aReponduSansTexte;
  if (l.envoi !== null) return l.envoi === 'prevue' ? SYNTHESE.reponsePrevue : SYNTHESE.reponseIncertaine;
  return l.ticket !== null ? null : SYNTHESE.pasRepondu(l.raison);
}

function Demande({ l, noms }: { l: LigneSynthese; noms: Noms | undefined }) {
  const nom = noms?.get(l.dossier) ?? null;
  const phrase = ecrit(l);
  return (
    <li className="sy-demande" data-demande={l.dossier}>
      <div className="sy-tete">
        <p className="sy-qui"><span className="fort">{nom ?? SYNTHESE.sansNom}</span> <span className="secondaire">{l.sujet}</span></p>
        {l.urgente && <MarqueurUrgente />}
        {l.nature !== null && l.action !== null && <Marqueur famille="etat-attention">{SYNTHESE.nature[l.nature]}</Marqueur>}
      </div>
      {l.demande !== null && <p>{l.demande}</p>}
      {l.ticket !== null && <p><span className="fort">{SYNTHESE.leService}</span> {l.ticket.incertain ? SYNTHESE.ouvertureIncertaine(l.ticket.nom) : SYNTHESE.aOuvert(l.ticket.nom)}</p>}
      {phrase !== null && <p><span className="fort">{SYNTHESE.leService}</span> {phrase}</p>}
      {l.reponse !== null && l.reponse.texte !== null && <blockquote className="sy-reponse">{l.reponse.texte}</blockquote>}
      {l.action !== null
        ? <p className="sy-action"><span className="fort">{SYNTHESE.aFaire} :</span> {l.action}</p>
        : <p className="secondaire">{GROUPES_DEMANDES[l.groupe]}</p>}
      <p><Link href={`/dossiers/${l.dossier}`} className="sy-lien">{SYNTHESE.ouvrir}</Link></p>
    </li>
  );
}

function Section({ cle, titre, lignes, noms, vide }: { cle: string; titre: string; lignes: LigneSynthese[]; noms: Noms | undefined; vide?: string }) {
  if (lignes.length === 0 && vide === undefined) return null;
  return (
    <section className="section" aria-labelledby={`sy-${cle}`} data-section={cle}>
      <h2 id={`sy-${cle}`} className="display-sm">{titre}{lignes.length > 0 && ` (${lignes.length})`}</h2>
      {lignes.length === 0 ? <EtatVide variante="ligne">{vide}</EtatVide> : <ul className="sy-liste">{lignes.map((l) => <Demande key={l.dossier} l={l} noms={noms} />)}</ul>}
    </section>
  );
}

export function SyntheseTournee(p: ProprietesSynthese) {
  return (
    <div className="sy-page">
      <EnTete titre={SYNTHESE.titre} phrase={SYNTHESE.intro} />
      {p.avis !== null && <p className="message-etat etat-attention" role="status" data-avis="tournee">{p.avis}</p>}
      {(p.precedente !== null || p.suivante !== null) && (
        <nav className="pagination" aria-label={SYNTHESE.navigation}>
          {p.precedente !== null && <Link href={p.precedente} className="bouton bouton-secondaire" rel="prev">{SYNTHESE.precedente}</Link>}
          {p.suivante !== null && <Link href={p.suivante} className="bouton bouton-secondaire" rel="next">{SYNTHESE.suivante}</Link>}
          {p.derniere !== null && <Link href={p.derniere} className="bouton bouton-secondaire">{SYNTHESE.revenir}</Link>}
        </nav>
      )}
      {p.titre !== null && (
        <section className="section" aria-labelledby="sy-titre" data-section="chiffres">
          <h2 id="sy-titre" className="display-sm">{p.titre}</h2>
          {p.echec && <p className="message-etat etat-attention" role="status">{SYNTHESE.enEchec}</p>}
          {p.synthese !== null && <ChiffresSynthese s={p.synthese} />}
          {p.synthese !== null && p.synthese.sansSuite > 0 && <p className="secondaire">{SYNTHESE.sansSuite(p.synthese.sansSuite)}</p>}
        </section>
      )}
      <AValider validations={p.validations} sujets={p.sujets} noms={p.noms} maintenant={p.maintenant} />
      {p.synthese === null
        ? p.vide ? <EtatVide>{SYNTHESE.vide}</EtatVide> : <p className="message-etat etat-echec" role="alert" data-lecture="impossible">{SYNTHESE.illisible}</p>
        : (
          <>
            <Section cle="a-vous" titre={SYNTHESE.titreAVous} lignes={p.synthese.aVous} noms={p.noms} vide={SYNTHESE.rienAVous} />
            <Section cle="traitees" titre={SYNTHESE.titreTraitees} lignes={p.synthese.traitees} noms={p.noms} />
            <Section cle="suivies" titre={SYNTHESE.titreSuivies} lignes={p.synthese.suivies} noms={p.noms} />
          </>
        )}
    </div>
  );
}
