// Commande (docs/application.md §3) : dossiers qui la citent et état Futurlog (commande et colis, tel que le dernier passage l'a vu), depuis
// la base (tout de suite) ; état Shopify lu en direct, dans sa frontière Suspense. L'URL porte le n° sans « # ».
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import 'server-only';
import { Tags } from '../../../../components/crm.tsx';
import { TableDossiersNommes } from '../../../../components/dossiers-nommes.tsx';
import { EnTete, EtatVide, Section, SourceIndisponible, Squelette, Vide, dateParis } from '../../../../lib/affichage.tsx';
import { base } from '../../../../lib/base.ts';
import { statut } from '../../../../lib/libelles.ts';
import { lireCommandeShopify } from '../../../../lib/lecture-directe.ts';
import { commande, lecteurSql, numeroDeRecherche } from '../../../../../store/vue-client.ts';
import { EtatFuturlog } from '../etat-futurlog.tsx';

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
        <div><dt>Client</dt><dd>{client?.nom ?? <Vide>inconnu</Vide>}</dd></div>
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

export default async function Commande({ params }: { params: Promise<{ numero: string }> }) {
  const numero = numeroDeRecherche(decodeURIComponent((await params).numero));
  if (numero === null) notFound();
  const dossiers = await commande(lecteurSql(base().db), numero);
  const maintenant = new Date();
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
      <Section titre="Dossiers qui la citent" id="titre-dossiers">
        {dossiers.length === 0
          ? <EtatVide variante="ligne" action={<Link href="/dossiers">Voir les dossiers</Link>}>Aucun dossier ne cite cette commande.</EtatVide>
          : <TableDossiersNommes dossiers={dossiers} maintenant={maintenant} legende={`Dossiers qui citent la commande ${numero}`} />}
      </Section>
    </>
  );
}
