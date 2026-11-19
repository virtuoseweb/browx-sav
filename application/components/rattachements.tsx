import Link from 'next/link';
import { DEMANDE } from '../lib/vocabulaire-equipe.ts';

// RATTACHEMENT-TARDIF-LECTURE (lot C, 2026-11-19) : la demande close reprise par celle-ci, et les demandes qui reprennent celle-ci (store/dossiers.ts
// lireRattachements), en liens ; jamais un numéro de demande affiché (docs/ux-equipe.md principe 1). Rien quand il n'y a aucun lien.
export function Rattachements({ suiteDe, reprisesDans }: { suiteDe: number | null; reprisesDans: readonly number[] }) {
  if (suiteDe === null && reprisesDans.length === 0) return null;
  return (
    <div className="dm-rattachements" data-rattachements="">
      {suiteDe !== null && <p className="marge-nulle" data-suite-de={suiteDe}>{DEMANDE.suiteDe} <Link href={`/dossiers/${suiteDe}`}>{DEMANDE.voirPrecedente}</Link></p>}
      {reprisesDans.map((id) => <p key={id} className="marge-nulle" data-reprise-dans={id}>{DEMANDE.repriseDans} <Link href={`/dossiers/${id}`}>{DEMANDE.voirSuite}</Link></p>)}
    </div>
  );
}
