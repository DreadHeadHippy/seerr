import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddMusicRequests1794992402051 implements MigrationInterface {
  name = 'AddMusicRequests1794992402051';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "music_request" ("id" SERIAL NOT NULL, "foreignArtistId" character varying NOT NULL, "requestKey" character varying NOT NULL, "artistName" character varying NOT NULL, "foreignAlbumId" character varying, "albumTitle" character varying, "serverId" integer, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "requestedById" integer, CONSTRAINT "UQ_music_request_key" UNIQUE ("requestKey"), CONSTRAINT "PK_music_request_id" PRIMARY KEY ("id"))`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_music_request_artist" ON "music_request" ("foreignArtistId") `
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_music_request_user" ON "music_request" ("requestedById") `
    );
    await queryRunner.query(
      `ALTER TABLE "music_request" ADD CONSTRAINT "FK_music_request_requestedBy" FOREIGN KEY ("requestedById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE NO ACTION`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "music_request" DROP CONSTRAINT "FK_music_request_requestedBy"`
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_music_request_user"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_music_request_artist"`);
    await queryRunner.query(`DROP TABLE "music_request"`);
  }
}
