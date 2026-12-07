import { User } from '@server/entity/User';
import { DbAwareColumn } from '@server/utils/DbColumnHelper';
import {
  Column,
  Entity,
  Index,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';

/**
 * Who requested which artist or album. Music is always auto-approved and has
 * no quota: Lidarr owns monitoring, downloading and availability, so this is
 * only the record of the request (the music counterpart of MediaRequest).
 */
@Entity()
@Unique(['requestKey'])
export class MusicRequest {
  @PrimaryGeneratedColumn()
  public id: number;

  /** MusicBrainz artist id, as Lidarr uses it. */
  @Column({ type: 'varchar' })
  @Index()
  public foreignArtistId: string;

  /**
   * `userId|artistId|albumId`: one row per user per artist or album, enforced
   * by the database so concurrent duplicate requests cannot both be saved.
   */
  @Column({ type: 'varchar' })
  public requestKey: string;

  @Column({ type: 'varchar' })
  public artistName: string;

  /** Set for album requests; empty for whole-artist requests. */
  @Column({ type: 'varchar', nullable: true })
  public foreignAlbumId?: string | null;

  @Column({ type: 'varchar', nullable: true })
  public albumTitle?: string | null;

  @Column({ type: 'integer', nullable: true })
  public serverId?: number | null;

  @ManyToOne(() => User, { eager: true, onDelete: 'SET NULL' })
  @Index()
  public requestedBy?: User | null;

  @DbAwareColumn({ type: 'datetime', default: () => 'CURRENT_TIMESTAMP' })
  public createdAt: Date;

  constructor(init?: Partial<MusicRequest>) {
    Object.assign(this, init);
  }
}
