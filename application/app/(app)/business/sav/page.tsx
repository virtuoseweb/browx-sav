// Mes chiffres > SAV (§K.7) : phrase selon le mode d'envoi du service, volume avec comparaison et douze mois, qui a traité, temps récupéré (base en minutes
// réglable, server action enregistrerMinutes), délais (médiane en valeur principale, moyenne à côté), motifs, taux pour 100 commandes, produits, table et
// export. Lectures : base seule (lot S, lot D) ; aucun numéro de commande ni donnée de cliente n'est affiché. « Traitée seule » (ce qui s'est passé) et
// « L'aurait traitée seule » (ce qui se serait passé) ne s'additionnent jamais. Avant la première demande enregistrée, chaque partie le dit, jamais 0 ;
// une période comparée qui commence avant elle n'est pas montrée, une période choisie à cheval sur elle est dite partielle (vueSav).
import Link from 'next/link';
import { Suspense } from 'react';
import type { ReactNode } from 'react';
import 'server-only';
import { BarresHorizontales } from '../../../../components/graphiques/barres-horizontales.tsx';
import { BarresMensuelles } from '../../../../components/graphiques/barres-mensuelles.tsx';
import { TableDonnees } from '../../../../components/graphiques/table-donnees.tsx';
import { EnTeteEquipe } from '../../../../components/crm.tsx';
import { EtatVide, Section, SqueletteTableau } from '../../../../lib/affichage.tsx';
import { base } from '../../../../lib/base.ts';
import { ISSUES_MINUTES, chargerBase, chargerSav, chargerSavMois, chargerSavProduits, champsCaches, csvSav, hrefChiffres, hrefFiche, produitsSav, vueSav } from '../../../../lib/chiffres-donnees.ts';
import type { BaseChiffres, Lu, MoisSav, Parametres, ProduitSav, SavProduits, VueSav } from '../../../../lib/chiffres-donnees.ts';
import { TRAITEMENTS } from '../../../../lib/chiffres-sav.ts';
import type { Delai, SortieSav } from '../../../../lib/chiffres-sav.ts';
import {
  LIBELLES_TRAITEMENT, NOTES_SAV, TEXTES, dureeEnMots, ecartSavEnMots, heuresEnMots, nombre, phraseBaseMinutes, phraseEnTeteSav, phraseProjection, phraseProjectionPotentielle, phraseReglageMinutes, phraseSavLie, phraseTauxSav,
  pour100Commandes, pourcent,
} from '../../../../lib/chiffres-textes.ts';
import type { IssueMinutes } from '../../../../lib/chiffres-textes.ts';
import type { CelluleCsv } from '../../../../lib/chiffres-csv.ts';
import { sujetAffiche } from '../../../../lib/demandes.ts';
import { CHIFFRES_EQUIPE as M } from '../../../../lib/vocabulaire-equipe.ts';
import { MINUTES_MAX, MINUTES_MIN } from '../../../../../store/chiffres-reglages.ts';
import { BandeauFraicheur } from '../bandeau-fraicheur.tsx';
import { Selecteur } from '../selecteur.tsx';
import { enregistrerMinutes } from './commandes-minutes.ts';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'SAV · Mes chiffres · SAV Brow.X' };

const CHEMIN = '/business/sav';
const AUCUNE = 'Aucune demande enregistrée sur cette période.';
const libelleSujet = (k: string | null): string => sujetAffiche(k);

function Carte({ libelle, cle, valeur, note }: { libelle: string; cle: string; valeur: string; note?: ReactNode }) {
  return (
    <div className="carte carte-synthese" data-carte={cle}>
      <p className="carte-libelle">{libelle}</p>
      <span className="valeur" data-mesure={cle}>{valeur}</span>
      {note !== undefined && <span className="secondaire">{note}</span>}
    </div>
  );
}

function Notes({ v, codes }: { v: VueSav; codes: readonly SortieSav['notes'][number][] }) {
  const n = v.notes.filter((c) => codes.includes(c));
  if (n.length === 0) return null;
  return <div className="cf-notes">{n.map((c) => <p key={c} className="secondaire marge-nulle" data-note={c}>{NOTES_SAV[c]}</p>)}</div>;
}

function Volume({ s, v, mois }: { s: SortieSav; v: VueSav; mois: Lu<MoisSav[]> }) {
  const ref = v.reference;
  return (
    <>
      <div className="cartes cartes-mesure cf-resume">
        <Carte libelle="Demandes" cle="demandes" valeur={`${v.partielle ? 'au moins ' : ''}${nombre(s.courante.demandes)!}`} note={ecartSavEnMots(s.ecart, s.ecartRelatif, ref !== null)} />
        <Carte libelle="Période comparée" cle="demandes-reference" valeur={ref === null ? 'pas de comparaison' : nombre(ref.demandes)!} />
        <Carte libelle="Ouvertes depuis moins de 2 jours" cle="recentes" valeur={nombre(s.courante.ouvertesDepuisMoinsDe2Jours)!} note="peuvent encore recevoir une réponse" />
      </div>
      <Notes v={v} codes={['periode_en_cours', 'historique_court', 'reference_absente']} />
      {mois.etat !== 'ok' ? <p className="secondaire marge-nulle">{TEXTES.sourceIllisible}</p> : (
        <BarresMensuelles id="sav-mois" titre="Demandes par mois" description="Demandes enregistrées chaque mois, jusqu'au dernier jour lu. Un mois sans barre : avant la première demande enregistrée. Un mois incomplet est marqué partiel : le mois en cours, ou celui de la première demande quand elle arrive en cours de mois." unite="nombre"
          legende={{ courante: 'Demandes', reference: null }} mois={mois.valeur.map((m) => ({ cle: m.mois, valeur: m.demandes, reference: null, partiel: m.partiel }))} />
      )}
    </>
  );
}

// Deux niveaux d'en-têtes : le groupe (un <tbody> par groupe, son th scope="rowgroup" ne couvre que ses lignes), puis le traitement. Une ligne par
// traitement, jamais une somme de « traitée seule » et « l'aurait traitée seule ». « Pas encore de réponse » n'est rangée ni sous le service ni sous l'équipe.
const NIVEAUX: readonly [string, readonly (typeof TRAITEMENTS)[number][]][] = [
  ['Le service', ['traite_seul', 'service_puis_equipe', 'aurait_traite_seul', 'ticket_seul']],
  ['L\'équipe', ['equipe']],
  ['En attente', ['sans_reponse']],
];
function QuiATraite({ s, v }: { s: SortieSav; v: VueSav }) {
  const total = s.courante.demandes;
  return (
    <>
      <div className="tableau-cadre" tabIndex={0} role="region" aria-label="Qui a traité les demandes">
        <table className="cf-qui">
          <thead><tr><th scope="col">Qui</th><th scope="col">Traitement</th><th scope="col" className="nombre">Demandes</th><th scope="col" className="nombre">Part</th><th scope="col" className="nombre">Période comparée</th></tr></thead>
          {NIVEAUX.map(([niveau, ts]) => (
            <tbody key={niveau} data-niveau={niveau}>
              {ts.map((t, i) => (
                <tr key={t} data-traitement={t}>
                  {i === 0 && <th scope="rowgroup" rowSpan={ts.length}>{niveau}</th>}
                  <th scope="row">{LIBELLES_TRAITEMENT[t]}</th>
                  <td className="nombre" data-valeur={t}>{t === 'aurait_traite_seul' && !s.ombreMesuree ? 'non mesuré' : nombre(s.courante.parTraitement[t])}</td>
                  <td className="nombre">{total === 0 || (t === 'aurait_traite_seul' && !s.ombreMesuree) ? '–' : pourcent(s.courante.parTraitement[t] / total)}</td>
                  <td className="nombre">{v.reference === null ? '–' : t === 'aurait_traite_seul' && s.ombreMesureeReference === false ? 'non mesuré' : nombre(v.reference.parTraitement[t])}</td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
      <p className="secondaire marge-nulle">« Traitée seule » dit ce qui s&apos;est passé, « L&apos;aurait traitée seule » ce qui se serait passé avec l&apos;envoi ouvert : les deux ne s&apos;additionnent pas.</p>
      <Notes v={v} codes={['envoi_coupe_aucun_traite_seul']} />
    </>
  );
}

function Temps({ s, v, b, reglage }: { s: SortieSav; v: VueSav; b: BaseChiffres; reglage: IssueMinutes | null }) {
  const t = s.temps;
  // Les deux chiffres, chacun à part, jamais additionnés : ce qui s'est passé et ce qui se serait passé (§H.1). Sans demande enregistrée : aucun chiffre (W-M4).
  const absent = s.etat === 'absent';
  return (
    <>
      {!absent && (
        <div className="cartes cartes-mesure cf-resume">
          <Carte libelle="Temps récupéré (traitées seules)" cle="heures" valeur={heuresEnMots(t.heures)} note={phraseProjection(t.parMois, t.parAn, v.sansProjection)} />
          <Carte libelle="Temps qui aurait été récupéré (l'aurait traitée seule)" cle="heures-potentielles" valeur={heuresEnMots(t.heuresPotentielles)} note={phraseProjectionPotentielle(t.heuresPotentielles, t.potentielParMois, t.potentielParAn, v.sansProjection)} />
        </div>
      )}
      {absent && <EtatVide variante="ligne"><span data-sav-etat="absent">{AUCUNE}</span></EtatVide>}
      <p className="marge-nulle" data-base-minutes={t.minutesParDemande}>{phraseBaseMinutes(t.minutesParDemande)} <a href="#reglage-minutes" className="lien">Modifier</a></p>
      {!absent && (
        <TableDonnees legende="Si une demande prend plus ou moins de temps" colonnes={['Traitées seules', 'Auraient été traitées seules']}
          lignes={t.sensibilite.map((x) => ({ libelle: `${x.minutes} minute${x.minutes > 1 ? 's' : ''} par demande`, cellules: [heuresEnMots(x.heures), heuresEnMots(x.heuresPotentielles)] }))} />
      )}
      <Notes v={v} codes={['temps_mesure_pas_travail']} />
      <form action={enregistrerMinutes} className="cf-form" id="reglage-minutes" aria-label="Minutes par demande">
        {champsCaches(b.choix, []).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <label className="cf-champ">Minutes par demande traitée
          <input type="number" name="minutes" min={MINUTES_MIN} max={MINUTES_MAX} step={1} defaultValue={t.minutesParDemande} required inputMode="numeric" />
        </label>
        <button type="submit" className="bouton bouton-secondaire" data-enregistrer-minutes>Enregistrer</button>
      </form>
      {reglage !== null && <p className={reglage === 'enregistre' || reglage === 'inchange' ? 'secondaire marge-nulle' : 'cf-message marge-nulle'} role="status" data-reglage={reglage}>{phraseReglageMinutes(reglage, t.minutesParDemande)}</p>}
    </>
  );
}

function ligneDelai(libelle: string, cle: string, d: Delai | null) {
  const v = (x: number | null) => dureeEnMots(x) ?? '–';
  if (d === null) return <tr key={cle} data-delai={cle}><th scope="row">{libelle}</th><td colSpan={5} className="secondaire">pas de comparaison</td></tr>;
  if (d.medianeMinutes === null) return <tr key={cle} data-delai={cle}><th scope="row">{libelle}</th><td colSpan={4} className="secondaire">{d.n === 0 ? 'aucune réponse' : `${nombre(d.n)} réponse${d.n > 1 ? 's' : ''} seulement : pas de délai donné sous 10`}</td><td className="nombre">{nombre(d.n)}</td></tr>;
  return (
    <tr key={cle} data-delai={cle}>
      <th scope="row">{libelle}</th>
      <td className="nombre fort" data-mediane={cle}>{v(d.medianeMinutes)}</td>
      <td className="nombre" data-moyenne={cle}>{v(d.moyenneMinutes)}{d.etale ? ' (quelques demandes très longues)' : ''}</td>
      <td className="nombre">{v(d.q1Minutes)} à {v(d.q3Minutes)}</td>
      <td className="nombre">{v(d.p90Minutes)}</td>
      <td className="nombre">{nombre(d.n)}</td>
    </tr>
  );
}
function Delais({ s, v }: { s: SortieSav; v: VueSav }) {
  return (
    <>
      <div className="tableau-cadre" tabIndex={0} role="region" aria-label="Délais de réponse">
        <table className="cf-qui">
          <thead><tr><th scope="col">Délai</th><th scope="col" className="nombre">Médiane</th><th scope="col" className="nombre">Moyenne</th><th scope="col" className="nombre">La moitié du milieu</th><th scope="col" className="nombre">9 sur 10 en moins de</th><th scope="col" className="nombre">Réponses</th></tr></thead>
          <tbody>
            {ligneDelai('Première réponse', 'premiere', s.premiereReponse)}
            {ligneDelai('Première réponse, période comparée', 'premiere-reference', v.premiereReponseReference)}
            {ligneDelai('Durée de traitement (jusqu\'à la dernière réponse)', 'traitement', s.traitement)}
            {s.parTraitementDelai.map((x) => ligneDelai(`Première réponse : ${LIBELLES_TRAITEMENT[x.traitement].toLocaleLowerCase('fr')}`, `premiere-${x.traitement}`, x.premiereReponse))}
          </tbody>
        </table>
      </div>
      <p className="secondaire marge-nulle">La médiane est la valeur principale : la moitié des demandes a eu sa réponse plus vite. Chaque délai est compté {TEXTES.delaisNote}.</p>
      <Notes v={v} codes={['gmail_derniere_reponse_seulement']} />
    </>
  );
}

function Motifs({ s, v }: { s: SortieSav; v: VueSav }) {
  if (s.motifs.length === 0) return <EtatVide variante="ligne">{AUCUNE}</EtatVide>;
  return (
    <BarresHorizontales id="sav-motifs" titre="Demandes par motif" description="Nombre de demandes de la période par motif, avec la période comparée quand elle existe." unite="nombre"
      {...(v.reference === null ? {} : { legende: { courante: 'Période choisie', reference: 'Période comparée' } })}
      lignes={s.motifs.map((m) => ({
        cle: m.sujet ?? 'autre', libelle: libelleSujet(m.sujet), valeur: m.demandes, ...(m.reference === null ? {} : { reference: m.reference }),
        note: `${pourcent(m.part)} des demandes ; traitées seules : ${nombre(m.traiteSeul)}, l'aurait traitée seule : ${s.ombreMesuree ? nombre(m.auraitTraiteSeul) : 'non mesuré'}`,
      }))} />
  );
}

function Taux({ s }: { s: SortieSav }) {
  const c = pour100Commandes(s.tauxParCommande.courante);
  const r = pour100Commandes(s.tauxParCommande.reference);
  return (
    <>
      <div className="cartes cartes-mesure cf-resume">
        <Carte libelle="Demandes pour 100 commandes" cle="taux" valeur={c ?? 'non calculé'} note={r === null ? 'pas de comparaison' : `contre ${r} sur la période comparée`} />
      </div>
      <p className="secondaire marge-nulle">{phraseTauxSav}</p>
    </>
  );
}

function ParProduit({ b, sav, produits }: { b: BaseChiffres; sav: SavProduits; produits: ProduitSav[] }) {
  const phrase = phraseSavLie(sav.etat === 'ok' ? { etat: 'ok', rattachees: sav.rattachees, sansRattachement: sav.sansRattachement, minimumDepuis: sav.minimumDepuis } : sav);
  if (sav.etat !== 'ok' || produits.length === 0) return <EtatVide variante="ligne"><span data-sav-produits={sav.etat}>{phrase}</span></EtatVide>;
  return (
    <>
      <p className="secondaire marge-nulle" data-sav-produits="ok">{phrase}</p>
      <BarresHorizontales id="sav-produits" titre="Produits les plus concernés" description="Demandes de la période dont la commande contient le produit (une demande compte une fois par produit de sa commande)." unite="nombre"
        lignes={produits.map((p) => ({ cle: p.cle, libelle: p.titre, valeur: p.demandes, href: hrefFiche(p.cle, b.choix) }))} />
    </>
  );
}

function TableEtExport({ s }: { s: SortieSav }) {
  const t = csvSav(s, libelleSujet);
  const texte = (x: CelluleCsv): string | null => (x === null ? null : typeof x === 'number' ? new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(x) : typeof x === 'string' ? x : null);
  return <TableDonnees legende="Comptes de la période" colonnes={t.entetes.slice(1)} lignes={t.lignes.map((l) => ({ libelle: String(l[0]), cellules: l.slice(1).map(texte) }))} />;
}

const SECTIONS: readonly [string, string][] = [['Volume', 'volume'], ['Qui a traité', 'qui'], ['Temps récupéré', 'temps'], ['Délais de réponse', 'delais'], ['Par motif', 'motifs'], ['Taux de demandes', 'taux'], ['Par produit', 'produits'], ['Table', 'table']];

async function Contenu({ b, sav, mois, rattachement, reglage }: { b: BaseChiffres; sav: Promise<Lu<SortieSav>>; mois: Promise<Lu<MoisSav[]>>; rattachement: Promise<{ sav: SavProduits; produits: ProduitSav[] }>; reglage: IssueMinutes | null }) {
  const [l, m, r] = await Promise.all([sav, mois, rattachement]);
  if (l.etat !== 'ok') return <>{SECTIONS.map(([t, id]) => <Section key={id} titre={t} id={id}><EtatVide variante="ligne">{TEXTES.sourceIllisible}</EtatVide></Section>)}</>;
  const s = l.valeur;
  const v = vueSav(s);
  const enTete = <p className="cf-ouverture" data-sav-mode={s.modeEnvoi}>{phraseEnTeteSav(s.modeEnvoi, v.reponsesService)}</p>;
  // Avant la première demande enregistrée : chaque section le dit, aucun compte (W-M4). Le réglage des minutes reste accessible.
  if (s.etat === 'absent') {
    return (
      <>
        {enTete}
        {SECTIONS.map(([t, id]) => <Section key={id} titre={t} id={id}>{id === 'temps' ? <Temps s={s} v={v} b={b} reglage={reglage} /> : <EtatVide variante="ligne"><span data-sav-etat="absent">{AUCUNE}</span></EtatVide>}</Section>)}
      </>
    );
  }
  const contenus: Record<string, ReactNode> = {
    volume: <Volume s={s} v={v} mois={m} />, qui: <QuiATraite s={s} v={v} />, temps: <Temps s={s} v={v} b={b} reglage={reglage} />, delais: <Delais s={s} v={v} />, motifs: <Motifs s={s} v={v} />,
    taux: <Taux s={s} />, produits: <ParProduit b={b} sav={r.sav} produits={r.produits} />, table: <TableEtExport s={s} />,
  };
  return <>{enTete}{SECTIONS.map(([t, id]) => <Section key={id} titre={t} id={id}>{contenus[id]}</Section>)}</>;
}

export default async function Sav({ searchParams }: { searchParams: Promise<Parametres> }) {
  const params = await searchParams;
  const db = base().db;
  const ariane = [{ href: '/business', libelle: M.titre }];
  let b;
  try {
    b = await chargerBase(db, params, new Date());
  } catch (e) {
    console.error(`[mes-chiffres] base : ${e instanceof Error ? e.name : 'erreur'}`);
    return (<><EnTeteEquipe titre="SAV" courant="SAV" ariane={ariane} /><EtatVide>{TEXTES.sourceIllisible}</EtatVide></>);
  }
  if (b.etat === 'vide') {
    return (<><EnTeteEquipe titre="SAV" courant="SAV" ariane={ariane} /><BandeauFraicheur couverture={b.couverture} dernierJour={null} /><EtatVide>Aucun chiffre enregistré pour le moment.</EtatVide></>);
  }
  const reglage = typeof params.reglage === 'string' && (ISSUES_MINUTES as readonly string[]).includes(params.reglage) ? params.reglage as IssueMinutes : null;
  const sav = chargerSav(db, b);
  const mois = chargerSavMois(db, b);
  const rattachement = chargerSavProduits(db, b).then(async (x) => ({ sav: x, produits: await produitsSav(db, x).catch(() => []) }));
  return (
    <>
      <EnTeteEquipe titre="SAV" courant="SAV" ariane={[{ href: hrefChiffres('/business', b.choix), libelle: M.titre }]}
        actions={<Link href={hrefChiffres(`${CHEMIN}/export`, b.choix)} className="bouton bouton-secondaire" data-export prefetch={false}>Télécharger en CSV</Link>} />
      <Selecteur chemin={CHEMIN} choix={b.choix} periode={b.periode} erreurs={b.erreurs} repetees={b.repetees} dernierJour={b.dernierJour} />
      <BandeauFraicheur couverture={b.couverture} dernierJour={b.dernierJour} />
      <Suspense fallback={<SqueletteTableau lignes={6} libelle="Lecture des demandes" />}><Contenu b={b} sav={sav} mois={mois} rattachement={rattachement} reglage={reglage} /></Suspense>
    </>
  );
}
