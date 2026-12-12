import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddLibraryRequests1795100000060 implements MigrationInterface {
  name = 'AddLibraryRequests1795100000060';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "library_request" ("id" SERIAL NOT NULL, "kind" character varying NOT NULL, "requestKey" character varying NOT NULL, "externalId" character varying NOT NULL, "title" character varying NOT NULL, "creator" character varying, "year" character varying, "coverUrl" character varying, "downstreamId" integer, "status" character varying NOT NULL DEFAULT 'pending', "attempts" integer NOT NULL DEFAULT 0, "lastAttemptAt" TIMESTAMP WITH TIME ZONE, "nextAttemptAt" TIMESTAMP WITH TIME ZONE, "lastError" character varying, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "requestedById" integer, CONSTRAINT "UQ_library_request_key" UNIQUE ("requestKey"), CONSTRAINT "PK_library_request_id" PRIMARY KEY ("id"))`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_library_request_kind" ON "library_request" ("kind") `
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_library_request_status" ON "library_request" ("status") `
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_library_request_user" ON "library_request" ("requestedById") `
    );
    await queryRunner.query(
      `ALTER TABLE "library_request" ADD CONSTRAINT "FK_library_request_requestedBy" FOREIGN KEY ("requestedById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE NO ACTION`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "library_request" DROP CONSTRAINT "FK_library_request_requestedBy"`
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_library_request_user"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_library_request_status"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_library_request_kind"`);
    await queryRunner.query(`DROP TABLE "library_request"`);
  }
}
