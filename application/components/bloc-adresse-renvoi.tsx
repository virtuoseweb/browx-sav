// Adresse de livraison d'un renvoi (RENVOI-ARTICLES-1228) : rendu pur, partagé par le formulaire (client) et par la fiche à confirmer (serveur).
import { RENVOI } from '../lib/vocabulaire-renvoi.ts';

export function BlocAdresse({ lignes, pointRelais }: { lignes: string[] | null; pointRelais: boolean }) {
  return (
    <section aria-label={RENVOI.adresse} data-adresse-renvoi={lignes === null ? 'illisible' : 'lue'}>
      <p className="dm-etiquette marge-nulle">{RENVOI.adresse}{pointRelais ? ` · ${RENVOI.pointRelais}` : ''}</p>
      {lignes === null
        ? <p className="message-etat etat-attention">{RENVOI.adresseIllisible}</p>
        : <><address className="dm-renvoi-adresse">{lignes.join('\n')}</address><p className="caption secondaire marge-nulle">{RENVOI.adresseAide}</p></>}
    </section>
  );
}
