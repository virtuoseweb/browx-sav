CREATE TABLE "reponses_equipe" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "reponses_equipe_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"titre" text NOT NULL,
	"contenu" text NOT NULL,
	"cree_par" text NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	"modifie_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reponses_equipe_titre" CHECK (char_length(btrim("reponses_equipe"."titre")) between 1 and 80),
	CONSTRAINT "reponses_equipe_contenu" CHECK (char_length(btrim("reponses_equipe"."contenu")) between 1 and 5000),
	CONSTRAINT "reponses_equipe_cree_par" CHECK (char_length("reponses_equipe"."cree_par") between 1 and 200)
);
