import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddMusicRequests1794992401991 implements MigrationInterface {
  name = 'AddMusicRequests1794992401991';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "music_request" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "foreignArtistId" varchar NOT NULL, "requestKey" varchar NOT NULL, "artistName" varchar NOT NULL, "foreignAlbumId" varchar, "albumTitle" varchar, "serverId" integer, "createdAt" datetime NOT NULL DEFAULT (CURRENT_TIMESTAMP), "requestedById" integer, CONSTRAINT "UQ_music_request_key" UNIQUE ("requestKey"), CONSTRAINT "FK_music_request_requestedBy" FOREIGN KEY ("requestedById") REFERENCES "user" ("id") ON DELETE SET NULL ON UPDATE NO ACTION)`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_music_request_artist" ON "music_request" ("foreignArtistId") `
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_music_request_user" ON "music_request" ("requestedById") `
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_music_request_user"`);
    await queryRunner.query(`DROP INDEX "IDX_music_request_artist"`);
    await queryRunner.query(`DROP TABLE "music_request"`);
  }
}
