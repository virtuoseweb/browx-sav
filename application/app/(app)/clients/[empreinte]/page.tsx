// Fiche client (docs/application.md §3) : dossiers ouverts puis clos, commandes citées et comptes, depuis la base (tout de suite) ; bloc
// Shopify lu en direct (nom, tags, commandes) à partir des n° cités, en flux (Suspense). L'URL porte l'empreinte, jamais l'adresse.
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import 'server-only';
import { LiensCommandes, Marqueur, Section, SourceIndisponible, Squelette, TableDossiers, dateParis, hrefClientShopify, hrefCommande } from '../../../../components/crm.tsx';
import { base } from '../../../../lib/base.ts';
import { lireClientShopify } from '../../../../lib/lecture-directe.ts';
import type { CommandeAffichee } from '../../../../lib/lecture-directe.ts';
import { clientParEmpreinte, estOuvert, lecteurSql } from '../../../../../store/vue-client.ts';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Client · SAV Brow.X' };

// Format de hacherDemandeur : HMAC-SHA256 en hexadécimal.
const EMPREINTE = /^[0-9a-f]{64}$/;

function Commandes({ commandes }: { commandes: CommandeAffichee[] }) {
  return (
    <div className="tableau-cadre crm-cadre">
      <table className="crm-table">
        <thead><tr><th>Commande</th><th>Créée</th><th>Expédition</th><th>Remboursement</th><th>Retours</th></tr></thead>
        <tbody>
          {commandes.map((c) => (
            <tr key={c.numero}>
              <td data-label="Commande"><Link href={hrefCommande(c.numero)} className="code crm-fort">{c.numero}</Link></td>
              <td data-label="Créée" className="code">{dateParis(new Date(c.creeeLe))}</td>
              <td data-label="Expédition" className="code">{c.annuleeLe ? 'annulée' : c.statutExpedition}</td>
              <td data-label="Remboursement">{c.remboursement ? 'oui' : 'non'}</td>
              <td data-label="Retours" className="code">{c.statutsRetours.join(', ') || 'aucun'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function BlocShopify({ empreinte, numeros }: { empreinte: string; numeros: string[] }) {
  const lecture = await lireClientShopify(process.env, empreinte, numeros, new Date());
  if (lecture.etat !== 'ok') return <SourceIndisponible source="Shopify" lecture={lecture} />;
  const { client, fiches, historique } = lecture.valeur;
  return (
    <div className="crm-pile" data-source="shopify">
      <div className="carte">
        <span className="caption-mono secondaire">Client Shopify</span>
        {client === null ? (
          <span className="secondaire">Aucune commande citée n'est à l'adresse de ce client.</span>
        ) : (
          <>
            <span className="body-md-strong">{client.nom ?? 'sans nom'}</span>
            {client.id !== null && <Link href={hrefClientShopify(client.id)} className="crm-fort" data-fiche-shopify>fiche Shopify</Link>}
            <span className="crm-liens">
              {client.commandes !== null && <span className="secondaire">{client.commandes} commande{client.commandes > 1 ? 's' : ''} en tout</span>}
              {client.tags.map((t) => <span key={t} className="marqueur etat-ombre">{t}</span>)}
            </span>
          </>
        )}
      </div>
      <div className="crm-liens">
        {fiches.map((f) => (
          <span key={f.numero} className="crm-liens">
            <span className="code">{f.numero}</span>
            {f.commande === null ? <Marqueur classe="etat-attention">absente de Shopify</Marqueur>
              : f.duClient ? <Marqueur classe="etat-envoi">à son adresse</Marqueur> : <Marqueur classe="etat-attention">autre adresse</Marqueur>}
          </span>
        ))}
      </div>
      {historique !== null && historique.length > 0 && <Commandes commandes={historique} />}
    </div>
  );
}

export default async function Client({ params }: { params: Promise<{ empreinte: string }> }) {
  const empreinte = (await params).empreinte;
  if (!EMPREINTE.test(empreinte)) notFound();
  const dossiers = await clientParEmpreinte(lecteurSql(base().db), empreinte);
  if (dossiers.length === 0) notFound();
  const maintenant = new Date();
  const ouverts = dossiers.filter((d) => estOuvert(d, maintenant));
  const clos = dossiers.filter((d) => !estOuvert(d, maintenant));
  const commandes = [...new Set(dossiers.flatMap((d) => d.commandes))].sort();
  return (
    <>
      <header className="entete-page">
        <span className="caption-mono secondaire">Client</span>
        <h1 className="display-md crm-coupe">Client <span className="code">{empreinte.slice(0, 12)}</span></h1>
        <p className="code secondaire crm-sans-marge crm-coupe" title="Empreinte de l'adresse (HMAC-SHA256)">{empreinte}</p>
      </header>

      <section className="cartes" aria-label="Synthèse du client">
        <div className="carte"><span className="caption-mono secondaire">Dossiers ouverts</span><span className="valeur">{ouverts.length}</span></div>
        <div className="carte"><span className="caption-mono secondaire">Dossiers clos</span><span className="valeur">{clos.length}</span></div>
        <div className="carte"><span className="caption-mono secondaire">Commandes citées</span><LiensCommandes numeros={commandes} /></div>
        <div className="carte">
          <span className="caption-mono secondaire">Décisions · envois · tickets</span>
          <span className="valeur">{dossiers.reduce((n, d) => n + d.decisions, 0)} · {dossiers.reduce((n, d) => n + d.envois, 0)} · {dossiers.reduce((n, d) => n + d.tickets, 0)}</span>
        </div>
      </section>

      <Section titre="Dossiers ouverts" id="titre-ouverts">
        {ouverts.length === 0 ? <div className="etat-vide"><p>Aucun dossier ouvert.</p></div> : <TableDossiers dossiers={ouverts} maintenant={maintenant} sansClient />}
      </Section>
      <Section titre="Dossiers clos" id="titre-clos">
        {clos.length === 0 ? <div className="etat-vide"><p>Aucun dossier clos.</p></div> : <TableDossiers dossiers={clos} maintenant={maintenant} sansClient />}
      </Section>
      <Section titre="Shopify" id="titre-shopify" action={<span className="code secondaire">lu en direct</span>}>
        <Suspense fallback={<Squelette lignes={3} libelle="Lecture de Shopify" />}><BlocShopify empreinte={empreinte} numeros={commandes} /></Suspense>
      </Section>
    </>
  );
}
