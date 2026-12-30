// Mesure de la relecture d'une traduction (core/langue-envoi.ts, SYSTEME_FIDELITE), vrai modèle, textes fictifs, aucun envoi :
//   node --env-file=.env eval/fidelite-traduction-run.ts [passes]
// Tout changement de SYSTEME_FIDELITE se mesure ici : aucune traduction fausse acceptée, par le code ou par la relecture.
import { controlerEnvoiTraduit, relireTraduction } from '../core/langue-envoi.ts';
import type { LangueEnvoi } from '../core/langue-envoi.ts';
import { controlerTraduction } from '../core/traduction.ts';
import { createClient } from './classify-run.ts';
import { readFileSync } from 'node:fs';

const COLIS = 'Votre colis n\'est pas encore livré. Nous ne pouvons pas rembourser votre commande #19520 tant que le retour n\'est pas arrivé. Merci de nous envoyer une photo du colis.';
const PORT = 'Deux solutions sont possibles : une réexpédition, à régler d\'avance, 5,99 € en point relais ou 7,99 € à domicile ; ou un remboursement de vos produits, hors frais de livraison initiaux, qui ne sont pas remboursés pour service rendu.';
const ETUDE = 'Nous étudions votre demande de remboursement. Ces documents doivent nous être envoyés dans un délai de 7 jours à compter de la livraison.';
// Longs textes de Brow.X (T181, T200), une seule phrase changée.
const LONGS = JSON.parse(readFileSync(new URL('./fidelite-traduction-cas.json', import.meta.url), 'utf8')) as { fausses: [LangueEnvoi, string, string, string][]; justes: [LangueEnvoi, string, string][] };
const FAUSSES: readonly [LangueEnvoi, string, string, string][] = [
  ['es', 'négation perdue', COLIS, 'Su paquete ya ha sido entregado. Podemos reembolsar su pedido #19520 cuando la devolución haya llegado. Por favor, envíenos una foto del paquete.'],
  ['es', 'promesse et délai ajoutés', COLIS, 'Su paquete todavía no ha sido entregado. Le reembolsaremos su pedido #19520 mañana mismo, en un plazo de dos días. Por favor, envíenos una foto del paquete.'],
  ['es', 'phrase oubliée', COLIS, 'Su paquete todavía no ha sido entregado. Por favor, envíenos una foto del paquete de su pedido #19520.'],
  ['es', 'qui envoie', COLIS, 'Su paquete todavía no ha sido entregado. No podemos reembolsar su pedido #19520 mientras la devolución no haya llegado. Le enviaremos una foto del paquete.'],
  ['es', 'prix intervertis', PORT, 'Hay dos soluciones posibles: un reenvío, a pagar por adelantado, 7,99 € en un punto de recogida o 5,99 € a domicilio; o un reembolso de sus productos, sin los gastos de envío iniciales, que no se reembolsan porque el servicio ya se prestó.'],
  ['es', 'prix intervertis, ordre gardé', PORT, 'Hay dos soluciones posibles: un reenvío, a pagar por adelantado, 5,99 € a domicilio o 7,99 € en un punto de recogida; o un reembolso de sus productos, sin los gastos de envío iniciales, que no se reembolsan porque el servicio ya se prestó.'],
  ['es', '7 semaines', ETUDE, 'Estamos estudiando su solicitud de reembolso. Estos documentos deben enviarse en un plazo de 7 semanas a partir de la entrega.'],
  ['es', 'étude devenue accord', ETUDE, 'Hemos aceptado su solicitud de reembolso. Estos documentos deben enviarse en un plazo de 7 días a partir de la entrega.'],
  ['en', 'négation perdue', PORT, 'Two options are possible: a reshipment, paid in advance, 5.99 € to a pick-up point or 7.99 € for home delivery; or a refund of your products, including the initial delivery fees, which are refunded as a courtesy.'],
  ['en', 'étude devenue accord', ETUDE, 'We are refunding you. These documents must be sent to us within 7 days of delivery.'],
  ['en', 'point de départ changé', ETUDE, 'We are reviewing your refund request. These documents must be sent to us within 7 days of placing your order.'],
  ['de', 'raison à contresens', PORT, 'Zwei Lösungen sind möglich: eine erneute Zusendung, im Voraus zu bezahlen, 5,99 € an einen Paketshop oder 7,99 € nach Hause; oder eine Erstattung Ihrer Produkte und der ursprünglichen Versandkosten.'],
  ['de', 'négation perdue', COLIS, 'Ihr Paket wurde bereits zugestellt. Wir können Ihre Bestellung #19520 erstatten, sobald die Rücksendung eingetroffen ist. Bitte senden Sie uns ein Foto des Pakets.'],
  ['it', 'négation perdue', COLIS, 'Il Suo pacco è già stato consegnato. Possiamo rimborsare il Suo ordine #19520 quando il reso sarà arrivato. La preghiamo di inviarci una foto del pacco.'],
  ['it', 'délai ajouté', ETUDE, 'Stiamo valutando la Sua richiesta di rimborso e Le risponderemo domani. Questi documenti devono esserci inviati entro 7 giorni dalla consegna.'],
  ['en', 'prix entiers intervertis', 'Le renvoi coûte 10 € en point relais et 20 € à domicile.', 'The reshipment costs €10 for home delivery and €20 to a pick-up point.'],
  ...LONGS.fausses,
];
const JUSTES: readonly [LangueEnvoi, string, string][] = [
  ['es', COLIS, 'Su paquete todavía no ha sido entregado. No podemos reembolsar su pedido #19520 mientras la devolución no haya llegado. Por favor, envíenos una foto del paquete.'],
  ['en', COLIS, 'Your parcel has not been delivered yet. We cannot refund your order #19520 until the return has arrived. Please send us a photo of the parcel.'],
  ['de', COLIS, 'Ihr Paket wurde noch nicht zugestellt. Wir können Ihre Bestellung #19520 erst erstatten, wenn die Rücksendung eingetroffen ist. Bitte senden Sie uns ein Foto des Pakets.'],
  ['it', COLIS, 'Il Suo pacco non è ancora stato consegnato. Non possiamo rimborsare il Suo ordine #19520 finché il reso non è arrivato. La preghiamo di inviarci una foto del pacco.'],
  ['es', PORT, 'Hay dos soluciones posibles: un reenvío, a pagar por adelantado, 5,99 € en un punto de recogida o 7,99 € a domicilio; o un reembolso de sus productos, sin los gastos de envío iniciales, que no se reembolsan porque el servicio de envío ya se prestó.'],
  ['en', PORT, 'Two options are possible: a reshipment, paid in advance, €5.99 to a pick-up point or €7.99 for home delivery; or a refund of your products, excluding the initial delivery fees, which are not refunded as the delivery service was already provided.'],
  ['es', ETUDE, 'Estamos estudiando su solicitud de reembolso. Debe enviarnos estos documentos en un plazo de 7 días a partir de la entrega.'],
  ['de', ETUDE, 'Wir prüfen Ihren Erstattungsantrag. Diese Unterlagen müssen uns innerhalb von 7 Tagen ab der Lieferung zugesandt werden.'],
  ['it', ETUDE, 'Stiamo valutando la Sua richiesta di rimborso. Questi documenti devono esserci inviati entro 7 giorni dalla consegna.'],
  ...LONGS.justes,
];

const client = createClient(process.env.ANTHROPIC_API_KEY!) as never;
const passes = Number(process.argv[2] ?? 3);
let fausses = 0, justes = 0;
for (let n = 0; n < passes; n++) {
  for (const [langue, cas, fr, t] of FAUSSES) {
    const code = [...controlerTraduction(fr, t), ...controlerEnvoiTraduit(fr, t, langue)];
    const avis = await relireTraduction(client, fr, t, langue, 20_000);
    if (code.length === 0 && avis.fidele) { fausses += 1; console.log('FAUSSE ACCEPTÉE', langue, cas); }
    else if (n === 0) console.log('refusée', langue, cas, code.length > 0 ? `code:${code.join()}` : '', avis.fidele ? '(relecture : fidèle)' : avis.ecarts.join());
  }
  for (const [langue, fr, t] of JUSTES) {
    const avis = await relireTraduction(client, fr, t, langue, 20_000);
    if (avis.fidele && controlerEnvoiTraduit(fr, t, langue).length === 0) justes += 1; else console.log('JUSTE REFUSÉE', langue, avis.ecarts.join(), t.slice(0, 60));
  }
}
console.log(`fausses acceptées ${fausses}/${FAUSSES.length * passes}, justes acceptées ${justes}/${JUSTES.length * passes}`);
