// Une campagne marketing (lot M1) : l'e-mail tel qu'il partira (prénom d'exemple, pied et lien de désinscription ajoutés par le service), puis :
//  - brouillon : la liste relue, les exclusions par raison, le nombre de destinataires joignables et les jours de quota (600 à 30 par jour = 20 jours),
//    la case de confirmation ; planifier recalcule tout côté serveur et refuse si le nombre a changé ;
//  - planifiée ou en cours : l'avancement et « Arrêter » ;
//  - terminée ou arrêtée : l'avancement.
// Hors brouillon (lot M3) : ventes attribuées (réelles, ou en mode « J'observe » celles qui auraient été attribuées), la règle en clair, les réponses reçues.
// Mode « J'observe » : chaque destinataire est simulé (aucun e-mail) et compte au quota ; une campagne simulée n'est pas rejouée quand l'envoi s'ouvre.
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { base } from '../../../../../lib/base.ts';
import { exigerAdmin } from '../../../../../lib/role.ts';
import { EnTete, EtatVide, Marqueur, Section, Vide, dateParis } from '../../../../../lib/affichage.tsx';
import { RAISONS_EN_CLAIR, REFUS_EN_CLAIR, STATUTS_EN_CLAIR, apercuDeListe, reglagesMarketing, urlPubliqueMarketing } from '../../../../../lib/marketing.ts';
import type { ReglagesCourants } from '../../../../../lib/marketing.ts';
import { comptesParIssue, derniereAttribution, lireCampagne, RAISONS_MARKETING, reponsesParCampagne, ventesParCampagne } from '../../../../../../store/marketing.ts';
import type { CampagneLue } from '../../../../../../store/marketing.ts';
import { listeDeCode } from '../../../../../../connectors/shopify-marketing.ts';
import { corpsAvecPied, joursPourQuota, lienDesinscription, rendreTexte } from '../../../../../../core/marketing.ts';
import { Avancement, EtatModule, VentesEtReponses } from '../../commun.tsx';
import { arreter, planifier } from '../../commandes-marketing.ts';
import '../../../reglages/reglages.css';
import '../../../campagnes/campagnes.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Campagne marketing · SAV Brow.X' };

const ID = /^[1-9]\d{0,9}$/;
const CODE = /^[a-z_]{1,40}$/;
const PRENOM_EXEMPLE = 'Camille';
const fr = new Intl.NumberFormat('fr-FR');
const FAIT: Record<string, string> = { planifiee: 'Campagne planifiée : le prochain passage du module la prend, au plus le quota du jour.', arretee: 'Campagne arrêtée : plus aucun destinataire ne sera pris.' };

async function Planifier({ c, r }: { c: CampagneLue; r: ReglagesCourants }) {
  const l = listeDeCode(c.liste);
  if (l === null) return <EtatVide variante="ligne">Liste inconnue.</EtatVide>;
  const a = await apercuDeListe(base().db, l.code, r.frequenceJours, new Date());
  if (a.etat !== 'ok') return <EtatVide variante="ligne">Shopify n’a pas pu être lu ({a.raison}) : rechargez la page plus tard.</EtatVide>;
  const v = a.valeur;
  const jours = joursPourQuota(v.joignables, r.quota);
  return (
    <>
      <dl className="paires-ligne carte" aria-label="Destinataires">
        <div><dt>Clientes de la liste</dt><dd className="code">{fr.format(v.totalListe)}</dd></div>
        {RAISONS_MARKETING.filter((k) => v.exclusions[k] > 0).map((k) => (
          <div key={k} data-exclu={k}><dt>Exclues · {RAISONS_EN_CLAIR[k]!.toLowerCase()}</dt><dd className="code">{fr.format(v.exclusions[k])}</dd></div>
        ))}
        <div><dt>Destinataires joignables</dt><dd className="code fort" data-joignables={v.joignables}>{fr.format(v.joignables)}</dd></div>
        <div><dt>Durée au quota actuel</dt><dd className="code" data-jours={jours}>{jours} jour{jours > 1 ? 's' : ''} ({r.quota} par jour)</dd></div>
      </dl>
      {v.partiel && <p className="cp-alerte" role="note">Liste coupée aux {fr.format(v.lues)} abonnées qui ont le plus dépensé.</p>}
      {v.joignables === 0
        ? <EtatVide variante="ligne">Aucune cliente joignable : rien à planifier.</EtatVide>
        : (
          <form action={planifier} className="formulaire carte" data-planifier={c.id}>
            <input type="hidden" name="campagne" value={c.id} />
            <input type="hidden" name="nombre" value={v.joignables} />
            <label className="rg-case">
              <input type="checkbox" name="confirme" value="oui" required />
              <span>
                Je confirme : {fr.format(v.joignables)} cliente{v.joignables > 1 ? 's' : ''} recevr{v.joignables > 1 ? 'ont' : 'a'} cet e-mail, {r.quota} par jour au plus, soit {jours} jour{jours > 1 ? 's' : ''}.
                {r.envoi === 'ombre' ? ' Mode « J’observe » : chaque envoi est seulement simulé, aucun e-mail ne part, et la campagne ne sera pas rejouée à l’ouverture de l’envoi.' : ' Les e-mails partiront réellement.'}
              </span>
            </label>
            <button type="submit" className="bouton bouton-principal">Planifier pour {fr.format(v.joignables)} cliente{v.joignables > 1 ? 's' : ''}</button>
          </form>
        )}
    </>
  );
}

export default async function CampagneMarketing({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await exigerAdmin(); // réservé à l'administration (lib/role.ts) ; module coupé : introuvable
  const r = await reglagesMarketing();
  if (r === null || !r.actif) notFound();
  const { id: brut } = await params;
  if (!ID.test(brut)) notFound();
  const q = await searchParams;
  const refus = typeof q.refus === 'string' && CODE.test(q.refus) ? q.refus : null;
  const fait = typeof q.fait === 'string' && Object.hasOwn(FAIT, q.fait) ? q.fait : null;
  const { db } = base();
  const c = await lireCampagne(db, Number(brut));
  if (c === null) notFound();
  const comptes = (await comptesParIssue(db, [c.id])).get(c.id) ?? {};
  // Lot M3 : ventes attribuées (jours relus par le job) et réponses reçues dans la boîte du SAV.
  const [ventes, reponses, calculeLe] = c.statut === 'brouillon'
    ? [undefined, undefined, null]
    : await Promise.all([ventesParCampagne(db, [c.id]).then((m) => m.get(c.id)), reponsesParCampagne(db, [c.id]).then((m) => m.get(c.id)), derniereAttribution(db)]);
  const url = urlPubliqueMarketing();
  const lienExemple = lienDesinscription(url ?? 'https://adresse-publique-absente', '…');
  return (
    <>
      <EnTete
        ariane={[{ href: '/marketing', libelle: 'Marketing' }, { href: '/marketing/campagnes', libelle: 'Campagnes marketing' }]}
        titre={c.intitule}
        marqueurs={<><Marqueur famille={c.statut === 'arretee' ? 'etat-echec' : c.statut === 'terminee' ? 'etat-clos' : c.statut === 'brouillon' ? 'etat-brouillon' : 'etat-envoi'} titre={c.statut}>{STATUTS_EN_CLAIR[c.statut] ?? c.statut}</Marqueur><EtatModule r={r} urlPublique={url} /></>}
      />
      {fait !== null && <p className="secondaire marge-nulle" role="status" data-fait={fait}>{FAIT[fait]}</p>}
      {refus !== null && <p className="cp-alerte" role="alert" data-refus={refus}>{REFUS_EN_CLAIR[refus] ?? `Refusé (${refus}).`}</p>}
      <dl className="paires-ligne carte" aria-label="Campagne">
        <div><dt>Liste</dt><dd title={c.liste}>{listeDeCode(c.liste)?.nom ?? c.liste}</dd></div>
        <div><dt>Auteur</dt><dd className="code coupe">{c.auteur}</dd></div>
        <div><dt>Créée le</dt><dd className="code">{dateParis(c.creeLe)}</dd></div>
        <div><dt>Planifiée le</dt><dd className="code">{c.planifieeLe === null ? <Vide>pas encore</Vide> : dateParis(c.planifieeLe)}</dd></div>
      </dl>

      <Section titre="E-mail, tel qu’il partira" id="titre-apercu-email">
        <div className="carte" data-apercu-email={c.id}>
          <p className="marge-nulle"><span className="caption-mono secondaire">Objet </span><span className="fort">{rendreTexte(c.sujet, PRENOM_EXEMPLE)}</span></p>
          <p className="corps-texte">{corpsAvecPied(rendreTexte(c.contenu, PRENOM_EXEMPLE), lienExemple)}</p>
          <p className="secondaire marge-nulle">Prénom d’exemple : {PRENOM_EXEMPLE}. Le lien de désinscription est propre à chaque cliente et ne contient jamais son adresse.</p>
        </div>
      </Section>

      {c.statut === 'brouillon'
        ? (
          <Section titre="Planifier" id="titre-planifier">
            <Suspense fallback={<Vide>Lecture de la liste dans Shopify…</Vide>}><Planifier c={c} r={r} /></Suspense>
          </Section>
        )
        : (
          <Section titre="Avancement" id="titre-avancement"
            action={c.statut === 'planifiee' || c.statut === 'en_cours'
              ? (
                <form action={arreter} data-arreter={c.id}>
                  <input type="hidden" name="campagne" value={c.id} />
                  <button type="submit" className="bouton bouton-secondaire">Arrêter la campagne</button>
                </form>
              )
              : undefined}>
            <Avancement comptes={comptes} nonAbonnees={c.nonAbonnees} />
            {c.partiel && <p className="secondaire marge-nulle">Liste coupée au plafond à la planification.</p>}
          </Section>
        )}
      {c.statut !== 'brouillon' && (
        <Section titre="Ventes attribuées et réponses" id="titre-ventes-attribuees">
          <VentesEtReponses ventes={ventes} comptes={comptes} reponses={reponses} jours={r.attributionJours} calculeLe={calculeLe} />
        </Section>
      )}
    </>
  );
}
