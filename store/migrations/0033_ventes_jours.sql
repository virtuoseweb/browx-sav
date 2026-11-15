CREATE TABLE "ventes_jours" (
	"jour" date PRIMARY KEY NOT NULL,
	"commandes" integer,
	"annulees" integer,
	"total_centimes" bigint,
	"devise" text,
	"rembourse_centimes" bigint,
	"a_refaire" boolean DEFAULT false NOT NULL,
	"calcule_le" timestamp with time zone,
	CONSTRAINT "ventes_jours_calcule" CHECK ("ventes_jours"."a_refaire" or "ventes_jours"."calcule_le" is not null),
	CONSTRAINT "ventes_jours_compteurs" CHECK ("ventes_jours"."calcule_le" is null or ("ventes_jours"."commandes" >= 0 and "ventes_jours"."annulees" >= 0)),
	CONSTRAINT "ventes_jours_devise" CHECK ("ventes_jours"."devise" is null or char_length("ventes_jours"."devise") between 1 and 60)
);
--> statement-breakpoint
CREATE TABLE "ventes_jours_produits" (
	"jour" date NOT NULL,
	"produit_cle" text NOT NULL,
	"produit_id" bigint,
	"titre" text NOT NULL,
	"quantite" integer NOT NULL,
	CONSTRAINT "ventes_jours_produits_jour_produit_cle_pk" PRIMARY KEY("jour","produit_cle"),
	CONSTRAINT "ventes_jours_produits_titre" CHECK (char_length("ventes_jours_produits"."titre") between 1 and 300),
	CONSTRAINT "ventes_jours_produits_cle" CHECK (char_length("ventes_jours_produits"."produit_cle") between 3 and 310),
	CONSTRAINT "ventes_jours_produits_quantite" CHECK ("ventes_jours_produits"."quantite" >= 0)
);
--> statement-breakpoint
ALTER TABLE "ventes_jours_produits" ADD CONSTRAINT "ventes_jours_produits_jour_ventes_jours_jour_fk" FOREIGN KEY ("jour") REFERENCES "public"."ventes_jours"("jour") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ventes_jours_a_refaire" ON "ventes_jours" USING btree ("jour") WHERE "ventes_jours"."a_refaire";
