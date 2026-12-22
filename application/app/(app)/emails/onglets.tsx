// Onglets d'« E-mails clientes » : les e-mails automatiques d'une commande (EMAILS-AUTO-1222) et l'e-mail à un groupe (Shopify Email).
import Link from 'next/link';
import { EMAILS_AUTO } from '../../../lib/vocabulaire-emails-auto.ts';

const ONGLETS = [['automatiques', '/emails/automatiques', EMAILS_AUTO.onglet], ['groupe', '/emails', EMAILS_AUTO.ongletGroupe]] as const;

export function OngletsEmails({ actif }: { actif: (typeof ONGLETS)[number][0] }) {
  return (
    <nav className="onglets onglets-soulignes" aria-label="Pages des e-mails">
      {ONGLETS.map(([cle, href, libelle]) => <Link key={cle} href={href} className="onglet" aria-current={cle === actif ? 'page' : undefined}>{libelle}</Link>)}
    </nav>
  );
}
