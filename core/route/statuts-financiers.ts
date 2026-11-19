// Statuts financiers Shopify (Order.displayFinancialStatus, énumération OrderDisplayFinancialStatus, documentation Admin GraphQL 2026-01 lue le
// 2026-11-19) où un paiement a été encaissé : payée, remboursée en partie ou en totalité. Les autres (AUTHORIZED, EXPIRED, PARTIALLY_PAID, PENDING,
// VOIDED) : pas de paiement encaissé en entier. Partagé par la condition `commande_payee` du moteur (core/route/conditions.ts) et la fiche de
// remboursement (core/remboursement.ts) ; aucun import.
export const STATUTS_PAYES: readonly string[] = ['PAID', 'PARTIALLY_REFUNDED', 'REFUNDED'];
