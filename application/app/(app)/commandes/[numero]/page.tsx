// Commande (docs/application.md §3) : dossiers qui la citent et état Futurlog (commande et colis, tel que le dernier passage l'a vu), depuis
// la base (tout de suite) ; état Shopify lu en direct, dans sa frontière Suspense. L'URL porte le n° sans « # ».
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import 'server-only';
import { Section, SourceIndisponible, Squelette, TableDossiers, dateParis } from '../../../../components/crm.tsx';
import { base } from '../../../../lib/base.ts';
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
  if (lecture.valeur === null) return <div className="etat-vide"><p>Aucune commande Shopify ne porte ce n°.</p></div>;
  const { commande: c, tags, client } = lecture.valeur;
  return (
    <div className="carte" data-source="shopify">
      <dl className="crm-paires">
        <div><dt>Client</dt><dd>{client?.nom ?? 'inconnu'}</dd></div>
        <div><dt>Créée</dt><dd className="code">{dateParis(new Date(c.creeeLe))}</dd></div>
        <div><dt>Expédition</dt><dd className="code">{c.annuleeLe ? `annulée le ${dateParis(new Date(c.annuleeLe))}` : c.statutExpedition}</dd></div>
        <div><dt>Remboursement</dt><dd>{c.remboursement ? (c.articleRembourse ? 'oui, article remboursé' : 'oui') : 'non'}</dd></div>
        <div><dt>Retours</dt><dd className="code">{c.statutsRetours.join(', ') || 'aucun'}</dd></div>
        <div><dt>Code postal</dt><dd className="code">{c.codePostal ?? 'inconnu'}</dd></div>
        <div><dt>Articles</dt><dd>{c.lignes === null ? 'plus de 50 lignes, non lues' : c.lignes.join(', ')}</dd></div>
      </dl>
      {tags.length + (client?.tags.length ?? 0) > 0 && (
        <span className="crm-liens">{[...tags, ...(client?.tags ?? [])].map((t, i) => <span key={`${t}-${i}`} className="marqueur etat-ombre">{t}</span>)}</span>
      )}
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
      <header className="entete-page">
        <span className="caption-mono secondaire">Commande</span>
        <h1 className="display-md">Commande <span className="code">{numero}</span></h1>
      </header>
      <Section titre="Dossiers qui la citent" id="titre-dossiers">
        {dossiers.length === 0
          ? <div className="etat-vide"><p>Aucun dossier ne cite cette commande. <Link href="/dossiers">Voir les dossiers</Link></p></div>
          : <TableDossiers dossiers={dossiers} maintenant={maintenant} />}
      </Section>
      <div className="crm-deux">
        <Section titre="Shopify" id="titre-shopify" action={<span className="code secondaire">lu en direct</span>}>
          <Suspense fallback={<Squelette lignes={4} libelle="Lecture de Shopify" />}><BlocShopify numero={numero} /></Suspense>
        </Section>
        <Section titre="Futurlog" id="titre-futurlog" action={<span className="code secondaire">vu par le passage</span>}>
          <EtatFuturlog numeros={[numero]} />
        </Section>
      </div>
    </>
  );
}
