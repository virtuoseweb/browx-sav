// Journal du jour (tranche 4) : rendu pur de la page, sans lecture (la page app/(app)/journal/page.tsx lit la base et passe ce qu'il faut).
// Les lignes du rapport quotidien, sur une journée de minuit à minuit : en-tête (journée, mode observation le jour même), puis les sections dans leur
// ordre (à faire, service, attente du jour même, anomalies). Sous chaque ligne, un lien vers chaque demande concernée, nommé comme le titre de sa page
// (docs/ux-equipe.md §1, principe 1 : « Camille E., suivi de colis », jamais un numéro), douze au plus puis « et N autres ».
// Navigation : jour précédent, jour suivant (absent aujourd'hui), retour à aujourd'hui. Mots : lib/vocabulaire-equipe.ts (JOURNAL, NAVIGATION).
import Link from 'next/link';
import type { JournalCompose } from '../../store/journal-jour.ts';
import { EnTete } from '../lib/affichage.tsx';
import { liensMontres, nomDuLien } from '../lib/journal.ts';
import { JOURNAL, NAVIGATION } from '../lib/vocabulaire-equipe.ts';

export interface ProprietesJournal {
  journal: JournalCompose | null; // null : lecture impossible
  titre: string; // « mardi 17 novembre 2026 »
  precedent: string;
  suivant: string | null;
  aujourdhui: string | null; // lien de retour, absent le jour même
  avis: string | null; // jour demandé refusé
  attenteAilleurs: boolean; // jour passé : l'attente se lit sur le journal d'aujourd'hui
  sujets: ReadonlyMap<number, string | null>; // sujet affiché de chaque demande (null : inconnu)
  noms?: ReadonlyMap<number, string | null>; // nom court de la cliente (lib/demandes.ts nomCourt) ; absent pendant la lecture, null sans nom vérifié
}

export function JournalDuJour(p: ProprietesJournal) {
  return (
    <>
      <EnTete titre={NAVIGATION.journal} phrase={JOURNAL.intro} />
      {p.avis !== null && <p className="message-etat etat-attention" role="status" data-avis="jour">{p.avis}</p>}
      <nav className="pagination" aria-label={`${NAVIGATION.journal} : ${p.titre}`} data-navigation="jours">
        <Link href={p.precedent} className="bouton bouton-secondaire" rel="prev">{JOURNAL.jourPrecedent}</Link>
        {p.suivant !== null && <Link href={p.suivant} className="bouton bouton-secondaire" rel="next">{JOURNAL.jourSuivant}</Link>}
        {p.aujourdhui !== null && <Link href={p.aujourdhui} className="bouton bouton-secondaire">{JOURNAL.revenirAujourdhui}</Link>}
      </nav>
      {p.journal === null
        ? <p className="message-etat etat-echec" role="alert" data-lecture="impossible">{JOURNAL.lectureImpossible}</p>
        : (
          <>
            <div className="section" data-entete="journal">
              {p.journal.entete.map((t) => <p key={t} className="body-md">{t}</p>)}
            </div>
            {p.journal.sections.map((s) => (
              <section key={s.cle} className="section" aria-labelledby={`journal-${s.cle}`} data-section={s.cle}>
                <h2 id={`journal-${s.cle}`} className="display-sm">{s.titre}</h2>
                <ul className="liste-journal">
                  {s.lignes.map((l) => {
                    const { montres, reste } = liensMontres(l.dossiers);
                    return (
                      <li key={l.texte} data-ligne>
                        <p>{l.texte}</p>
                        {montres.length > 0 && (
                          <ul className="liste-journal-demandes" aria-label={JOURNAL.demandesConcernees}>
                            {montres.map((id) => (
                              <li key={id}>
                                <Link href={`/dossiers/${id}`} data-demande={id}>{nomDuLien(p.noms?.get(id) ?? null, p.sujets.get(id) ?? null)}</Link>
                              </li>
                            ))}
                            {reste > 0 && <li className="secondaire">{JOURNAL.etAutres(reste)}</li>}
                          </ul>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
            {p.attenteAilleurs && <p className="secondaire" data-attente="ailleurs">{JOURNAL.attenteAujourdhui}</p>}
          </>
        )}
    </>
  );
}
