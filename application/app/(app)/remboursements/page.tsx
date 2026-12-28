// « À confirmer » (D7, H12 b lot F ; avant : Remboursements à valider, H9 tranche 5) : ce qui attend le clic d'une personne. D'abord les demandes déjà
// répondues où il reste un geste, avec de quoi répondre d'ici (A-CONFIRMER-1225, lib/a-confirmer.ts), puis les actions
// préparées par le service (annulation, changement d'adresse, renvoi), puis les remboursements à valider, ceux validés qui restent à faire dans Shopify,
// puis ce que le service a préparé en essai (sans aucun clic). Page de l'équipe (aucune garde d'administration) ; entrée « À confirmer » du menu avec le
// nombre qui attend (lib/role.ts), et le lien d'Aujourd'hui. Lecture seule ici ; les clics passent par commandes-geste.ts et commandes-remboursement.ts.
// Aucune donnée de la cliente au-delà du n° de commande ; une lecture en échec se dit.
import { EnTete, EtatVide } from '../../../lib/affichage.tsx';
import { auth } from '../../../auth.ts';
import { ReglagesEcran } from '../../../components/reglages-ecran.tsx';
import { base } from '../../../lib/base.ts';
import { roleCourant } from '../../../lib/role.ts';
import { lienCommandeShopify } from '../../../lib/business.ts';
import { quand } from '../../../lib/demandes.ts';
import { A_CONFIRMER, DEMANDE, GESTE, REFUS_MANUEL } from '../../../lib/vocabulaire-equipe.ts';
import { FicheRemboursement, ListeRemboursements, MessageRetour } from '../../../components/fiche-remboursement.tsx';
import { Suspense } from 'react';
import { AdresseRenvoi } from '../../../components/adresse-renvoi.tsx';
import { RENVOI } from '../../../lib/vocabulaire-renvoi.ts';
import { EssaisGestes, FicheGeste, ListeGestes, MessageRetourGeste } from '../../../components/fiche-geste.tsx';
import { lireListeRemboursements } from '../../../../store/remboursements.ts';
import type { FicheLue } from '../../../../store/remboursements.ts';
import { gestesOuverts } from '../../../../store/gestes.ts';
import type { GesteLu } from '../../../../store/gestes.ts';
import { lireGestesAffiches, modesDesFiches, reponsesT53 } from '../../../lib/gestes-page.ts';
import { DemandesAConfirmer } from '../../../components/demandes-a-confirmer.tsx';
import { lireDemandesAConfirmer } from '../../../lib/a-confirmer.ts';
import { boiteSav } from '../../../lib/lecture-directe.ts';
import { reglagesEnvoiManuel } from '../../../../store/db.ts';
import { modeFactures } from '../../../../store/factures.ts';
import { listerDocumentsEquipe } from '../../../../store/documents-equipe.ts';
import { fichesEnAttenteDeLaCliente } from '../../../lib/remboursements-attente.ts';
import type { GesteAffiche } from '../../../lib/gestes-page.ts';
import { annulerValidationRemboursement, refuserRemboursement, remboursementFait, remboursementSansObjet, rembourserEtPrevenir, validerRemboursement } from './commandes-remboursement.ts';
import { reponsesDeRemboursement, texteRemboursement } from '../../../lib/reponse-remboursement.ts';
import { lireReponsesGestes } from '../../../lib/reponses-gestes.ts';
import { RembourserIci, retourRembourser } from '../dossiers/[id]/rembourser.tsx';
import { MessageFocalise } from '../../../components/conversation-client.tsx';
import { confirmerAction, constaterAction, noterRenvoiMainAction, refuserAction, sansObjetAction } from './commandes-geste.ts';
import '../dossiers/demandes.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: GESTE.ongletNavigateur };

const ACTIONS = { valider: validerRemboursement, refuser: refuserRemboursement, faite: remboursementFait, annuler: annulerValidationRemboursement, sansObjet: remboursementSansObjet };
const ACTIONS_GESTE = { confirmer: confirmerAction, refuser: refuserAction, sansObjet: sansObjetAction, constater: constaterAction, noterRenvoi: noterRenvoiMainAction };

export default async function PageAConfirmer({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [r, session, role] = await Promise.all([searchParams, auth(), roleCourant()]);
  const moi = session?.user?.email?.trim().toLowerCase() ?? '';
  const maintenant = new Date();
  const { db } = base();
  let reelles: FicheLue[] | null = null;
  let essais: FicheLue[] = [];
  try {
    ({ reelles, essais } = await lireListeRemboursements(db));
  } catch {
    reelles = null;
  }
  const [demandes, reglages, pro, gestes, gestesEssai, documentsEquipe] = await Promise.all([
    lireDemandesAConfirmer(db, maintenant, boiteSav(process.env)).catch(() => null),
    reglagesEnvoiManuel(db).catch(() => null),
    modeFactures(db).then((m) => m === 'pro', () => false),
    gestesOuverts(db, false).then((l) => lireGestesAffiches(db, l), () => null),
    gestesOuverts(db, true).catch((): GesteLu[] | null => null),
    listerDocumentsEquipe(db).then((l) => l.map(({ id, titre, taille }) => ({ id, titre, taille })), () => null), // DOCUMENTS-EQUIPE-1228
  ]);
  // Mêmes coupures, dans le même ordre, que « Répondre » d'une demande.
  const coupure = reglages === null ? DEMANDE.reglagesIllisibles : reglages.arret ? REFUS_MANUEL.arret_actif : !reglages.actif ? REFUS_MANUEL.envoi_manuel_coupe : null;
  const modes = reelles === null ? new Map<number, never>() : await modesDesFiches(db, reelles);
  const t53 = reelles === null ? new Map<number, never>() : await reponsesT53(db, reelles, modes).catch(() => new Map());
  // L'e-mail à la cliente de chaque fiche (jamais celles dont le service envoie déjà la confirmation) et les réponses types des gestes (REMBOURSER-ET-PREVENIR-1225).
  const boite = boiteSav(process.env);
  const [reponses, modeles, textes] = await Promise.all([
    reelles === null ? new Map() : reponsesDeRemboursement(db, reelles, boite, new Set(t53.keys())).catch(() => new Map()),
    lireReponsesGestes(db).catch(() => new Map<string, string>()),
    Promise.all((demandes ?? []).filter((d) => d.commande !== null && (d.rembourse !== null || d.gestes.includes('remboursement'))).map(async (d) => [d.id, d.rembourse !== null && d.rembourse.centimes === null ? null : await texteRemboursement(db, d.commande!, d.rembourse?.centimes ?? null)] as const))
      .then((l) => new Map(l.filter((x): x is readonly [number, string] => x[1] !== null))),
  ]);
  const rembourse = typeof r.rembourser === 'string' ? retourRembourser(r.rembourser) : null;
  const enAttente = await fichesEnAttenteDeLaCliente(db, (reelles ?? []).map((f) => f.id), maintenant).catch(() => new Set<number>()); // illisible : tout reste à valider
  const handle = process.env.SHOPIFY_STORE_HANDLE ?? '';
  const lien = (commande: string) => lienCommandeShopify(handle, commande);
  const fiche = (f: FicheLue) => (
    <li key={`r${f.id}`}>
      <FicheRemboursement f={f} lienShopify={lien(f.commande)} retour="/remboursements" quand={(d) => quand(d, maintenant)} actions={ACTIONS} lienDemande moi={moi}
        reponse={reponses.get(f.id) ?? null}
        formulaire={f.regle === 'sans_regle' && f.etat === 'a_valider' && !f.simulee ? <RembourserIci dossierId={f.dossierId} commande={f.commande} direct={{ action: rembourserEtPrevenir, retour: '/remboursements', reponse: reponses.get(f.id)?.proposee ?? null }} /> : null}
        admin={role === 'admin'} reponseApres={t53.get(f.id) ?? null} mode={modes.get(f.id)?.mode ?? 'personne'} rendue={modes.get(f.id)?.detail ?? null} plafondNonFixe={modes.get(f.id)?.plafondNonFixe ?? false} />
    </li>
  );
  const parId = new Map((gestes ?? []).map((x) => [x.g.id, x]));
  const ficheGeste = (g: GesteLu) => {
    const a: GesteAffiche = parId.get(g.id) ?? { g, clic: null, reponse: null, suiteAnnulation: null };
    return (
      <li key={`g${g.id}`}>
        <FicheGeste g={a.g} clic={a.clic} reponse={a.reponse} suiteAnnulation={a.suiteAnnulation} lienShopify={lien(g.commande)} retour="/remboursements" quand={(d) => quand(d, maintenant)} actions={ACTIONS_GESTE} lienDemande
          adresseRenvoi={g.type === 'renvoi' && !g.simule ? <Suspense fallback={<p className="secondaire marge-nulle" role="status">{RENVOI.lecture}</p>}><AdresseRenvoi numero={g.commande} /></Suspense> : null} />
      </li>
    );
  };
  return (
    <>
      <div className="entete-reglages">
        <EnTete titre={GESTE.titrePage} phrase={GESTE.intro} />
        <ReglagesEcran ecran="a_confirmer" q={r} />
      </div>
      <MessageRetourGeste code={typeof r.action === 'string' ? r.action : null} />
      <MessageRetour code={typeof r.remboursement === 'string' ? r.remboursement : null} />
      {rembourse !== null && <MessageFocalise className={`message-etat ${rembourse.erreur ? 'etat-attention' : 'etat-envoi'}`} attributs={{ 'data-retour-rembourser': '' }}>{rembourse.texte}</MessageFocalise>}
      {typeof r.envoi === 'string' && Object.hasOwn(A_CONFIRMER.envoye, r.envoi) && <p className="message-etat etat-envoi" role="status" data-envoi-a-confirmer={r.envoi}>{A_CONFIRMER.envoye[r.envoi]}</p>}
      {typeof r.reglees === 'string' && /^\d{1,3}$/.test(r.reglees) && <p className="message-etat etat-envoi" role="status" data-reglees={r.reglees}>{A_CONFIRMER.regle(Number(r.reglees))}</p>}
      <DemandesAConfirmer demandes={demandes} envoi={{ ouvert: coupure === null, coupure, pro, documentsEquipe, modeles, textes, rembourser: rembourserEtPrevenir, lienShopify: lien }} maintenant={maintenant} />
      {/* Lot UI 9 : rien à confirmer nulle part (lectures réussies) : une seule phrase au lieu de trois titres vides. */}
      {gestes !== null && gestes.length === 0 && reelles !== null && reelles.length === 0 && essais.length === 0 && gestesEssai !== null && gestesEssai.length === 0
        ? demandes !== null && demandes.length > 0 ? null : <EtatVide>{GESTE.vide}</EtatVide>
        : (
          <>
            <ListeGestes reels={gestes === null ? null : gestes.map((x) => x.g)} fiche={ficheGeste} />
            <ListeRemboursements enAttente={enAttente} reelles={reelles} essais={essais} fiche={fiche} />
            <EssaisGestes essais={gestesEssai} fiche={ficheGeste} />
          </>
        )}
    </>
  );
}
