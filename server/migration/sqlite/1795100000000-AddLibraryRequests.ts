import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddLibraryRequests1795100000000 implements MigrationInterface {
  name = 'AddLibraryRequests1795100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "library_request" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "kind" varchar NOT NULL, "requestKey" varchar NOT NULL, "externalId" varchar NOT NULL, "title" varchar NOT NULL, "creator" varchar, "year" varchar, "coverUrl" varchar, "downstreamId" integer, "status" varchar NOT NULL DEFAULT ('pending'), "attempts" integer NOT NULL DEFAULT (0), "lastAttemptAt" datetime, "nextAttemptAt" datetime, "lastError" varchar, "createdAt" datetime NOT NULL DEFAULT (CURRENT_TIMESTAMP), "requestedById" integer, CONSTRAINT "UQ_library_request_key" UNIQUE ("requestKey"), CONSTRAINT "FK_library_request_requestedBy" FOREIGN KEY ("requestedById") REFERENCES "user" ("id") ON DELETE SET NULL ON UPDATE NO ACTION)`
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
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_library_request_user"`);
    await queryRunner.query(`DROP INDEX "IDX_library_request_status"`);
    await queryRunner.query(`DROP INDEX "IDX_library_request_kind"`);
    await queryRunner.query(`DROP TABLE "library_request"`);
  }
}
