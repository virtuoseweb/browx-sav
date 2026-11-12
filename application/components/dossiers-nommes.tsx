// Tableau des dossiers avec le nom de la cliente (lot L13) : rendu d'abord avec les empreintes, puis avec les noms dès que Shopify a répondu
// (lecture bornée, lib/noms-clients.ts). Un Shopify lent ou en panne ne retarde pas la page et ne la fait pas échouer.
import { Suspense } from 'react';
import type { ComponentProps } from 'react';
import { nomsDesDossiers } from '../lib/noms-clients.ts';
import { TableDossiers } from './crm.tsx';

type Props = Omit<ComponentProps<typeof TableDossiers>, 'noms'>;

async function Nomme(props: Props) {
  const noms = await nomsDesDossiers(props.dossiers).catch(() => null);
  return <TableDossiers {...props} noms={noms} />;
}

export function TableDossiersNommes(props: Props) {
  return <Suspense fallback={<TableDossiers {...props} />}><Nomme {...props} /></Suspense>;
}
