import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { Notification, NotificationKind } from './notification.entity';

export interface NewNotification {
  kind: NotificationKind;
  title: string;
  body?: string | null;
  orderId?: string | null;
  /** The same key is notified once. */
  dedupeKey?: string | null;
}

const LIST_LIMIT = 50;

@Injectable()
export class NotificationsService {
  constructor(
    @InjectRepository(Notification)
    private readonly repo: Repository<Notification>,
  ) {}

  /** Never throws: a failed notification must not undo what caused it. */
  async add(n: NewNotification): Promise<void> {
    try {
      await this.repo
        .createQueryBuilder()
        .insert()
        .values({
          kind: n.kind,
          title: n.title.slice(0, 150),
          body: n.body ?? null,
          orderId: n.orderId ?? null,
          dedupeKey: n.dedupeKey ?? null,
        })
        .orIgnore()
        .execute();
    } catch {
      // The bell is a convenience.
    }
  }

  async list(): Promise<{ items: Notification[]; unread: number }> {
    const [items, unread] = await Promise.all([
      this.repo.find({ order: { createdAt: 'DESC' }, take: LIST_LIMIT }),
      this.repo.count({ where: { readAt: IsNull() } }),
    ]);
    return { items, unread };
  }

  async markRead(id: string): Promise<void> {
    await this.repo.update({ id, readAt: IsNull() }, { readAt: new Date() });
  }

  async markAllRead(): Promise<void> {
    await this.repo.update({ readAt: IsNull() }, { readAt: new Date() });
  }
}
