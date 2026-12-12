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

export type LibraryKind = 'comic' | 'book' | 'audiobook' | 'magazine';

export const LIBRARY_KINDS: readonly LibraryKind[] = [
  'comic',
  'book',
  'audiobook',
  'magazine',
];

export type LibraryStatus =
  | 'pending'
  | 'searching'
  | 'downloading'
  | 'available'
  | 'failed';

/**
 * A request for a comic (Kapowarr), book, audiobook or magazine
 * (LazyLibrarian). Unlike music, the status is stored here: the downstream
 * apps do not keep a "no matches" result, so Seerr remembers the attempt and
 * retries on a schedule.
 */
@Entity()
@Unique(['requestKey'])
export class LibraryRequest {
  @PrimaryGeneratedColumn()
  public id: number;

  @Column({ type: 'varchar' })
  @Index()
  public kind: LibraryKind;

  /** `userId|kind|externalId`: one row per user per item. */
  @Column({ type: 'varchar' })
  public requestKey: string;

  /** ComicVine id (comics), LazyLibrarian book id, or the magazine title. */
  @Column({ type: 'varchar' })
  public externalId: string;

  @Column({ type: 'varchar' })
  public title: string;

  /** Author, publisher or similar. */
  @Column({ type: 'varchar', nullable: true })
  public creator?: string | null;

  @Column({ type: 'varchar', nullable: true })
  public year?: string | null;

  @Column({ type: 'varchar', nullable: true })
  public coverUrl?: string | null;

  /** Kapowarr's volume id, once the volume has been added there. */
  @Column({ type: 'integer', nullable: true })
  public downstreamId?: number | null;

  @Column({ type: 'varchar', default: 'pending' })
  @Index()
  public status: LibraryStatus;

  @Column({ type: 'integer', default: 0 })
  public attempts: number;

  @DbAwareColumn({ type: 'datetime', nullable: true })
  public lastAttemptAt?: Date | null;

  /** When the next automatic retry is due; empty once retries are used up. */
  @DbAwareColumn({ type: 'datetime', nullable: true })
  public nextAttemptAt?: Date | null;

  @Column({ type: 'varchar', nullable: true })
  public lastError?: string | null;

  @ManyToOne(() => User, { eager: true, onDelete: 'SET NULL' })
  @Index()
  public requestedBy?: User | null;

  @DbAwareColumn({ type: 'datetime', default: () => 'CURRENT_TIMESTAMP' })
  public createdAt: Date;

  constructor(init?: Partial<LibraryRequest>) {
    Object.assign(this, init);
  }
}
