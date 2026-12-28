// Commande (docs/application.md §3) : dossiers qui la citent et état Futurlog (commande et colis, tel que le dernier passage l'a vu), depuis
// la base (tout de suite) ; état Shopify lu en direct, dans sa frontière Suspense. L'URL porte le n° sans « # ».
//
// Lot A (2026-11-15) : bloc « Livraison et suivi » (adresse ou point relais, contact, suivi Shopify avec lien vérifié), partagé avec la demande.
// Lot U5 (docs/ux-equipe.md §3.5) : rôle equipe, même vocabulaire que la fiche. Cliente nommée avec un lien vers sa fiche, expédition en mots,
// transporteur en clair, demandes liées par nom et sujet ; ni code postal, ni tags, ni code Shopify, ni empreinte.
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import 'server-only';
import { Tags } from '../../../../components/crm.tsx';
import { TableDossiersNommes } from '../../../../components/dossiers-nommes.tsx';
import { EnTete, EtatVide, Section, SourceIndisponible, Squelette, Vide, dateParis } from '../../../../lib/affichage.tsx';
import { base } from '../../../../lib/base.ts';
import { statut } from '../../../../lib/libelles.ts';
import { lireCommandeShopify, lireLivraisonShopify } from '../../../../lib/lecture-directe.ts';
import { commande, lecteurSql, numeroDeRecherche } from '../../../../../store/vue-client.ts';
import { envoisDeLaCommande } from '../../../../../store/emails-auto.ts';
import { retoursDesCommandes, titresDesReferences } from '../../../../../store/logistique.ts';
import type { RetourDeCommande } from '../../../../../store/logistique.ts';
import { BlocRetourCommande } from '../../../../components/retour-commande.tsx';
import { RETOUR_FICHE } from '../../../../lib/vocabulaire-logistique.ts';
import type { DossierResume } from '../../../../../store/vue-client.ts';
import { EtatFuturlog } from '../etat-futurlog.tsx';
import { LivraisonSuivi } from '../../../../components/livraison-suivi.tsx';
import { EnTeteEquipe, ListeDemandes, hrefClientShopify } from '../../../../components/crm.tsx';
import type { GroupesDemandes } from '../../../../components/crm.tsx';
import { groupesDesDemandes } from '../../../../lib/demandes-base.ts';
import { reclamationsDeCommande } from '../../../../lib/echanges-base.ts';
import { arianeCommande } from '../../../../lib/echanges-cliente.ts';
import { dateCourte, dateLue, retoursEquipe } from '../../../../lib/fiche-cliente.ts';
import { hrefFicheCliente } from '../../../../lib/liaison-demande.ts';
import { intentionsDesDossiers } from '../../../../lib/intentions-dossiers.ts';
import type { Intentions } from '../../../../lib/intentions-dossiers.ts';
import { nomAffiche } from '../../../../lib/nom-affiche.ts';
import { nomsDesDossiers } from '../../../../lib/noms-clients.ts';
import { roleCourant } from '../../../../lib/role.ts';
import { DEMANDE, ECHANGES, EXPEDITION_EQUIPE, FICHE_CLIENTE, LIVRAISON, PHRASES } from '../../../../lib/vocabulaire-equipe.ts';
import '../../clients/clientes.css';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ numero: string }> }) {
  return { title: `Commande ${numeroDeRecherche((await params).numero) ?? ''} · SAV Brow.X` };
}

async function BlocShopify({ numero }: { numero: string }) {
  const lecture = await lireCommandeShopify(process.env, numero);
  if (lecture.etat !== 'ok') return <SourceIndisponible source="Shopify" lecture={lecture} />;
  if (lecture.valeur === null) return <EtatVide variante="ligne">Aucune commande Shopify ne porte ce n°.</EtatVide>;
  const { commande: c, tags, client } = lecture.valeur;
  return (
    <div className="carte" data-source="shopify">
      <dl className="paires-ligne">
        <div><dt>Client</dt><dd>{client?.id ? <Link href={hrefClientShopify(client.id)} data-fiche-client>{client.nom ?? 'sans nom'}</Link> : client?.nom ?? <Vide>inconnu</Vide>}</dd></div>
        <div><dt>Créée</dt><dd className="code">{dateParis(new Date(c.creeeLe))}</dd></div>
        <div><dt>Expédition</dt><dd>{c.annuleeLe ? <span className="code">annulée le {dateParis(new Date(c.annuleeLe))}</span> : <span title={c.statutExpedition}>{statut('expeditionShopify', c.statutExpedition).libelle}</span>}</dd></div>
        <div><dt>Remboursement</dt><dd>{c.remboursement ? (c.articleRembourse ? 'oui, article remboursé' : 'oui') : 'non'}</dd></div>
        <div><dt>Retours</dt><dd className="code">{c.statutsRetours.join(', ') || <Vide />}</dd></div>
        <div><dt>Code postal</dt><dd className="code">{c.codePostal ?? <Vide>inconnu</Vide>}</dd></div>
        <div><dt>Articles</dt><dd>{c.lignes === null ? 'plus de 50 lignes, non lues' : c.lignes.join(', ')}</dd></div>
        <div><dt>Tags</dt><dd><Tags tags={[...new Set([...tags, ...(client?.tags ?? [])])]} /></dd></div>
      </dl>
    </div>
  );
}

type LectureCommande = ReturnType<typeof lireCommandeShopify>;

// La commande, pour l'équipe : cliente, date, expédition en mots, articles. La lecture Shopify est partagée avec l'expédition (une seule).
async function CommandeEquipe({ lectureP, empreinte, emails }: { lectureP: LectureCommande; empreinte: string | null; emails: { intitule: string; le: Date }[] }) {
  const lecture = await lectureP;
  if (lecture.etat !== 'ok') return <SourceIndisponible source="Shopify" lecture={lecture} role="equipe" />;
  if (lecture.valeur === null) return <EtatVide variante="ligne">Shopify ne connaît aucune commande de ce numéro.</EtatVide>;
  const { commande: c, client } = lecture.valeur;
  const maintenant = new Date();
  const retour = retoursEquipe(c.statutsRetours);
  // Sans compte Shopify, la fiche par empreinte de la cliente qui a écrit à propos de cette commande (jamais affichée : seulement l'adresse du lien).
  const ficheSecours = client?.id ? null : hrefFicheCliente({ empreinte });
  const passee = dateLue(c.creeeLe);
  const annulee = dateLue(c.annuleeLe);
  return (
    <div className="carte" data-source="shopify">
      <dl className="paires-ligne fc-paires">
        <div><dt>Cliente</dt><dd>{client?.id ? <Link href={hrefClientShopify(client.id)} className="fort">{client.nom ?? FICHE_CLIENTE.sansNom}</Link> : client === null ? PHRASES.clienteSansCompte : (client.nom ?? FICHE_CLIENTE.sansNom)}{ficheSecours !== null && <>, <Link href={ficheSecours} data-fiche-cliente>{DEMANDE.voirSaFiche}</Link></>}</dd></div>
        <div><dt>Passée le</dt><dd>{passee === null ? <Vide>date inconnue</Vide> : dateCourte(passee, maintenant)}</dd></div>
        <div><dt>Expédition</dt><dd>{c.annuleeLe ? `${FICHE_CLIENTE.annulee}${annulee === null ? '' : ` le ${dateCourte(annulee, maintenant)}`}` : EXPEDITION_EQUIPE[c.statutExpedition] ?? 'état inconnu'}{c.remboursement && `, ${FICHE_CLIENTE.remboursee}`}{retour && `, ${retour}`}</dd></div>
        <div><dt>Articles</dt><dd>{c.lignes === null ? 'plus de 50 articles, non lus' : c.lignes.length === 0 ? <Vide>aucun</Vide> : <ul className="adresses">{c.lignes.map((l, i) => <li key={i}>{l}</li>)}</ul>}</dd></div>
        {emails.length > 0 && <div data-emails-auto><dt>E-mails automatiques</dt><dd><ul className="adresses">{emails.map((e, i) => <li key={i}>{e.intitule}, le {dateCourte(e.le, maintenant)}</li>)}</ul></dd></div>}
      </dl>
    </div>
  );
}

// Expédition, pour l'équipe : l'état Futurlog gardé en base, jugé par la règle unique de la fiche (lib/fiche-cliente.ts `suiviFuturlog`) avec la
// date et l'annulation lues dans Shopify ; Shopify sans réponse : rien d'affirmé, pas d'alerte.
async function ExpeditionEquipe({ numero, lectureP }: { numero: string; lectureP: LectureCommande }) {
  const lecture = await lectureP;
  const c = lecture.etat === 'ok' ? lecture.valeur?.commande ?? null : null;
  const commandes = new Map(c === null ? [] : [[numero, { creeeLe: c.creeeLe, annuleeLe: c.annuleeLe }]]);
  return <EtatFuturlog numeros={[numero]} role="equipe" commandes={commandes} />;
}

// En-tête : Clientes > cliente > Commande dès que Shopify a répondu et connaît la cliente (nom déjà lu par la page, lecture partagée) ; sinon l'existant.
async function EnTeteCommande({ numero, lectureP }: { numero: string; lectureP: LectureCommande }) {
  const lecture = await lectureP;
  const client = lecture.etat === 'ok' ? lecture.valeur?.client ?? null : null;
  const ariane = arianeCommande(client?.id ? { id: client.id, nom: client.nom ?? null } : null);
  return <EnTeteEquipe ariane={ariane} titre={<>Commande <span className="code">{numero}</span></>} courant={`Commande ${numero}`} />;
}

// Réclamation Futurlog liée à la commande, sous l'expédition : statut en mots et date, avec un lien vers la demande qui l'a ouverte.
function ReclamationsCommande({ lignes }: { lignes: { demande: number; texte: string }[] }) {
  if (lignes.length === 0) return null;
  return (
    <ul className="adresses" data-reclamations>
      {lignes.map((l) => <li key={l.demande} data-reclamation>{l.texte}. <Link href={`/dossiers/${l.demande}`}>{ECHANGES.voirDemande}</Link></li>)}
    </ul>
  );
}

// Demandes liées, nommées « Camille Exemple, suivi de colis » dès que Shopify a répondu (lecture bornée) ; sans réponse, le sujet seul.
async function DemandesNommees({ dossiers, maintenant, intentions, groupes }: { dossiers: DossierResume[]; maintenant: Date; intentions: Intentions; groupes: GroupesDemandes }) {
  const noms = await nomsDesDossiers(dossiers).catch(() => null);
  return <ListeDemandes demandes={dossiers} maintenant={maintenant} intentions={intentions} groupes={groupes} nom={(d) => nomAffiche(noms, d.client, 'equipe')} />;
}

// Retour de la commande (RETOURS-FICHE-1202), gardé en base par le passage ; aucun retour, ou lecture en panne : pas de bloc, la page se lit sans lui.
async function retourDeLaCommande(numero: string): Promise<RetourDeCommande[]> {
  return (await retoursDesCommandes(base().db, [numero]).catch(() => new Map<string, RetourDeCommande[]>())).get(numero) ?? [];
}

async function SectionRetour({ numero, retours }: { numero: string; retours: RetourDeCommande[] }) {
  if (retours.length === 0) return null;
  const titres = await titresDesReferences(base().db).catch(() => new Map<string, string>());
  return <Section titre={RETOUR_FICHE.titre} id="titre-retour"><BlocRetourCommande numero={numero} retours={retours} titres={titres} /></Section>;
}

export default async function Commande({ params }: { params: Promise<{ numero: string }> }) {
  const numero = numeroDeRecherche(decodeURIComponent((await params).numero));
  if (numero === null) notFound();
  const dossiers = await commande(lecteurSql(base().db), numero);
  const retours = await retourDeLaCommande(numero);
  const emails = await envoisDeLaCommande(base().db, numero).catch(() => []); // e-mails partis seuls (EMAILS-AUTO-1222)
  const maintenant = new Date();
  if (((await roleCourant()) ?? 'equipe') === 'equipe') {
    const lectureP = lireCommandeShopify(process.env, numero);
    const livraisonP = lireLivraisonShopify(process.env, numero);
    const [intentions, groupes] = await Promise.all([
      intentionsDesDossiers(dossiers.map((d) => d.id)), groupesDesDemandes(base().db, dossiers.map((d) => d.id), maintenant),
    ]);
    // Seulement les réclamations de CETTE commande (tickets.commande = '#15400'), tous statuts : une demande qui cite deux commandes ne prête pas l'autre.
    const reclamations = await reclamationsDeCommande(base().db, dossiers, groupes, numero, maintenant);
    const teteSeule = <EnTeteEquipe ariane={arianeCommande(null)} titre={<>Commande <span className="code">{numero}</span></>} courant={`Commande ${numero}`} />;
    return (
      <>
        <Suspense fallback={teteSeule}><EnTeteCommande numero={numero} lectureP={lectureP} /></Suspense>
        <div className="deux">
          <Section titre={FICHE_CLIENTE.titreCommande} id="titre-commande">
            <Suspense fallback={<Squelette lignes={4} hauteur={32} libelle="Lecture de la commande" />}><CommandeEquipe emails={emails} lectureP={lectureP} empreinte={dossiers.find((d) => d.client !== null)?.client ?? null} /></Suspense>
          </Section>
          <Section titre={FICHE_CLIENTE.titreExpedition} id="titre-expedition">
            <div className="carte"><Suspense fallback={<Squelette lignes={2} hauteur={32} libelle="Lecture de l'expédition" />}><ExpeditionEquipe numero={numero} lectureP={lectureP} /></Suspense><ReclamationsCommande lignes={reclamations} /></div>
          </Section>
        </div>
        <Section titre={LIVRAISON.titre} id="titre-livraison">
          <Suspense fallback={<Squelette lignes={4} hauteur={32} libelle={LIVRAISON.lectureEnCours} />}><LivraisonSuivi numero={numero} role="equipe" lectureP={livraisonP} avecFuturlog={false} /></Suspense>
        </Section>
        <SectionRetour numero={numero} retours={retours} />
        <Section titre={FICHE_CLIENTE.titreDemandesLiees} id="titre-demandes">
          {dossiers.length === 0 ? <EtatVide variante="ligne">{FICHE_CLIENTE.aucuneDemandeLiee}</EtatVide> : (
            <div className="carte fc-carte">
              <Suspense fallback={<ListeDemandes demandes={dossiers} maintenant={maintenant} intentions={intentions} groupes={groupes} />}><DemandesNommees dossiers={dossiers} maintenant={maintenant} intentions={intentions} groupes={groupes} /></Suspense>
            </div>
          )}
        </Section>
      </>
    );
  }
  return (
    <>
      <EnTete ariane={[{ href: '/dossiers', libelle: 'Dossiers' }]} titre={<>Commande <span className="code">{numero}</span></>} courant={`Commande ${numero}`} />
      <div className="deux">
        <Section titre="Shopify" id="titre-shopify" action={<span className="secondaire">lu en direct</span>}>
          <Suspense fallback={<Squelette lignes={4} hauteur={32} libelle="Lecture de Shopify" />}><BlocShopify numero={numero} /></Suspense>
        </Section>
        <Section titre="Futurlog" id="titre-futurlog" action={<span className="secondaire">vu par le passage</span>}>
          <div className="carte"><EtatFuturlog numeros={[numero]} /></div>
        </Section>
      </div>
      <Section titre={LIVRAISON.titre} id="titre-livraison" action={<span className="secondaire">lu en direct</span>}>
        <Suspense fallback={<Squelette lignes={4} hauteur={32} libelle={LIVRAISON.lectureEnCours} />}><LivraisonSuivi numero={numero} avecFuturlog={false} /></Suspense>
      </Section>
      <SectionRetour numero={numero} retours={retours} />
      <Section titre="Dossiers qui la citent" id="titre-dossiers">
        {dossiers.length === 0
          ? <EtatVide variante="ligne" action={<Link href="/dossiers">Voir les dossiers</Link>}>Aucun dossier ne cite cette commande.</EtatVide>
          : <TableDossiersNommes dossiers={dossiers} maintenant={maintenant} legende={`Dossiers qui citent la commande ${numero}`} />}
      </Section>
    </>
  );
}
