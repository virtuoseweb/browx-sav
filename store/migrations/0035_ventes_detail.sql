-- ventes_jours : finances du jour et sommes du niveau ligne
ALTER TABLE "ventes_jours" ADD COLUMN "remises_centimes" bigint;
ALTER TABLE "ventes_jours" ADD COLUMN "port_centimes" bigint;
ALTER TABLE "ventes_jours" ADD COLUMN "taxe_centimes" bigint;
ALTER TABLE "ventes_jours" ADD COLUMN "ca_produits_centimes" bigint;
ALTER TABLE "ventes_jours" ADD COLUMN "cout_centimes" bigint;
ALTER TABLE "ventes_jours" ADD COLUMN "ca_sans_cout_centimes" bigint;
ALTER TABLE "ventes_jours" ADD COLUMN "detail_le" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "ventes_jours" ADD CONSTRAINT "ventes_jours_finance" CHECK (
  ("remises_centimes" is null or "remises_centimes" >= 0) and ("port_centimes" is null or "port_centimes" >= 0)
  and ("taxe_centimes" is null or "taxe_centimes" >= 0) and ("ca_produits_centimes" is null or "ca_produits_centimes" >= 0)
  and ("cout_centimes" is null or "cout_centimes" >= 0) and ("ca_sans_cout_centimes" is null or "ca_sans_cout_centimes" >= 0));
--> statement-breakpoint
ALTER TABLE "ventes_jours" ADD CONSTRAINT "ventes_jours_detail" CHECK ("detail_le" is null or "calcule_le" is not null);
--> statement-breakpoint
-- ventes_jours_produits : CA et coût par produit et par jour
ALTER TABLE "ventes_jours_produits" ADD COLUMN "ca_centimes" bigint;
ALTER TABLE "ventes_jours_produits" ADD COLUMN "cout_centimes" bigint;
--> statement-breakpoint
ALTER TABLE "ventes_jours_produits" ADD CONSTRAINT "ventes_jours_produits_montants" CHECK (
  ("ca_centimes" is null or "ca_centimes" >= 0) and ("cout_centimes" is null or "cout_centimes" >= 0));
--> statement-breakpoint
CREATE INDEX "ventes_jours_produits_cle_jour" ON "ventes_jours_produits" USING btree ("produit_cle","jour");
--> statement-breakpoint
-- niveau commande : aucune donnée personnelle en clair
CREATE TABLE "ventes_commandes" (
  "id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "jour" date NOT NULL,
  "cree_le" timestamp with time zone NOT NULL,
  "commande_cle" text,
  "client_cle" text,
  "total_centimes" bigint,
  "remises_centimes" bigint,
  "port_centimes" bigint,
  "taxe_centimes" bigint,
  "rembourse_centimes" bigint,
  "devise" text,
  "taxes_incluses" boolean,
  CONSTRAINT "ventes_commandes_commande_cle" CHECK ("commande_cle" is null or "commande_cle" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "ventes_commandes_client_cle" CHECK ("client_cle" is null or "client_cle" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "ventes_commandes_montants" CHECK (
    ("total_centimes" is null or "total_centimes" >= 0) and ("remises_centimes" is null or "remises_centimes" >= 0)
    and ("port_centimes" is null or "port_centimes" >= 0) and ("taxe_centimes" is null or "taxe_centimes" >= 0)
    and ("rembourse_centimes" is null or "rembourse_centimes" >= 0)),
  CONSTRAINT "ventes_commandes_devise" CHECK ("devise" is null or char_length("devise") between 1 and 60)
);
--> statement-breakpoint
ALTER TABLE "ventes_commandes" ADD CONSTRAINT "ventes_commandes_jour_ventes_jours_jour_fk" FOREIGN KEY ("jour") REFERENCES "public"."ventes_jours"("jour") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "ventes_commandes_jour" ON "ventes_commandes" USING btree ("jour");
--> statement-breakpoint
CREATE INDEX "ventes_commandes_client" ON "ventes_commandes" USING btree ("client_cle","cree_le") WHERE "client_cle" is not null;
--> statement-breakpoint
CREATE INDEX "ventes_commandes_cle" ON "ventes_commandes" USING btree ("commande_cle") WHERE "commande_cle" is not null;
--> statement-breakpoint
CREATE TABLE "ventes_commandes_lignes" (
  "commande_ref" bigint NOT NULL,
  "ligne" integer NOT NULL,
  "produit_cle" text NOT NULL,
  "variante_id" bigint,
  "quantite" integer NOT NULL,
  "ca_centimes" bigint,
  "cout_centimes" bigint,
  CONSTRAINT "ventes_commandes_lignes_pk" PRIMARY KEY("commande_ref","ligne"),
  CONSTRAINT "ventes_commandes_lignes_cle" CHECK (char_length("produit_cle") between 3 and 310),
  CONSTRAINT "ventes_commandes_lignes_quantite" CHECK ("quantite" > 0),
  CONSTRAINT "ventes_commandes_lignes_montants" CHECK (
    ("ca_centimes" is null or "ca_centimes" >= 0) and ("cout_centimes" is null or "cout_centimes" >= 0))
);
--> statement-breakpoint
ALTER TABLE "ventes_commandes_lignes" ADD CONSTRAINT "ventes_commandes_lignes_ref_fk" FOREIGN KEY ("commande_ref") REFERENCES "public"."ventes_commandes"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "ventes_commandes_lignes_produit" ON "ventes_commandes_lignes" USING btree ("produit_cle");
--> statement-breakpoint
-- catalogue : coût d'achat actuel, stock, création (instantané relu au plus une fois par jour)
CREATE TABLE "catalogue_produits" (
  "produit_id" bigint PRIMARY KEY NOT NULL,
  "titre" text NOT NULL,
  "statut" text,
  "cree_le" timestamp with time zone,
  "lu_le" timestamp with time zone NOT NULL,
  CONSTRAINT "catalogue_produits_titre" CHECK (char_length("titre") between 1 and 300)
);
--> statement-breakpoint
CREATE TABLE "catalogue_variantes" (
  "variante_id" bigint PRIMARY KEY NOT NULL,
  "produit_id" bigint NOT NULL,
  "cout_centimes" bigint,
  "cout_devise" text,
  "stock" integer,
  "stock_suivi" boolean,
  "lu_le" timestamp with time zone NOT NULL,
  CONSTRAINT "catalogue_variantes_cout" CHECK ("cout_centimes" is null or "cout_centimes" >= 0)
);
--> statement-breakpoint
ALTER TABLE "catalogue_variantes" ADD CONSTRAINT "catalogue_variantes_produit_fk" FOREIGN KEY ("produit_id") REFERENCES "public"."catalogue_produits"("produit_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "catalogue_variantes_produit" ON "catalogue_variantes" USING btree ("produit_id");
