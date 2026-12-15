// src/sticky-notes/sticky-notes.service.ts
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { AuthUser } from '../auth/auth.types';
import { UserRole } from '../users/entities/user.entity';
import { assertOrderVisible } from '../common/store-scope';
import { StickyNote } from './entities/sticky-note.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { ServiceOrder } from '../service-order/entities/service-order.entity';
import { CreateStickyNoteDto } from './dto/create-sticky-note.dto';
import { UpdateStickyNoteDto } from './dto/update-sticky-note.dto';

/** Only the author's id and name leave the server, never the rest of the user. */
function withAuthor(note: StickyNote): StickyNote {
  if (note.createdBy) {
    const { id, fullName } = note.createdBy;
    note.createdBy = { id, fullName } as StickyNote['createdBy'];
  }
  return note;
}

@Injectable()
export class StickyNotesService {
  constructor(
    @InjectRepository(StickyNote)
    private stickyNotesRepository: Repository<StickyNote>,
    @InjectRepository(ServiceOrder)
    private serviceOrderRepository: Repository<ServiceOrder>,
    private readonly notifications: NotificationsService,
  ) {}

  async create(
    orderId: string,
    createStickyNoteDto: CreateStickyNoteDto,
    actor: AuthUser,
  ): Promise<StickyNote> {
    await assertOrderVisible(
      this.serviceOrderRepository.manager,
      orderId,
      actor,
      'write',
    );

    const stickyNote = this.stickyNotesRepository.create({
      ...createStickyNoteDto,
      orderService: { id: orderId } as ServiceOrder,
      createdById: actor.id,
      // Only a store's important or urgent note waits for the admin.
      reviewedAt:
        actor.role === UserRole.SUPER_ADMIN ||
        createStickyNoteDto.type === 'normal'
          ? new Date()
          : null,
    });

    const saved = await this.stickyNotesRepository.save(stickyNote);
    // A store's important or urgent note also rings the owner's bell.
    if (stickyNote.reviewedAt === null) {
      const order = await this.serviceOrderRepository.findOne({
        where: { id: orderId },
        select: { id: true, code: true },
      });
      await this.notifications.add({
        kind: 'store_note',
        title: `${createStickyNoteDto.type === 'urgent' ? 'Nota urgente' : 'Nota importante'} en ${order?.code ?? 'una orden'}`,
        body: createStickyNoteDto.content.slice(0, 300),
        orderId,
        dedupeKey: `note:${saved.id}`,
      });
    }
    return withAuthor(
      await this.stickyNotesRepository.findOneOrFail({
        where: { id: saved.id },
        relations: { createdBy: true },
      }),
    );
  }

  async findAllByOrder(
    orderId: string,
    actor: AuthUser,
  ): Promise<StickyNote[]> {
    await assertOrderVisible(
      this.serviceOrderRepository.manager,
      orderId,
      actor,
      'read',
    );
    const notes = await this.stickyNotesRepository.find({
      where: { orderService: { id: orderId } },
      relations: { createdBy: true },
      order: { createdAt: 'DESC' },
    });
    return notes.map(withAuthor);
  }

  async findOne(
    orderId: string,
    id: number,
    actor: AuthUser,
    access: 'read' | 'write' = 'read',
  ): Promise<StickyNote> {
    await assertOrderVisible(
      this.serviceOrderRepository.manager,
      orderId,
      actor,
      access,
    );
    const stickyNote = await this.stickyNotesRepository.findOne({
      where: { id, orderService: { id: orderId } },
    });
    if (!stickyNote) {
      throw new NotFoundException(
        `StickyNote with ID ${id} not found in order ${orderId}`,
      );
    }
    return stickyNote;
  }

  async update(
    orderId: string,
    id: number,
    updateStickyNoteDto: UpdateStickyNoteDto,
    actor: AuthUser,
  ): Promise<StickyNote> {
    const stickyNote = await this.findOne(orderId, id, actor, 'write');
    Object.assign(stickyNote, updateStickyNoteDto);
    return this.stickyNotesRepository.save(stickyNote);
  }

  /** The admin has read a store's note: it leaves «Hoy». */
  async review(
    orderId: string,
    id: number,
    actor: AuthUser,
  ): Promise<StickyNote> {
    const stickyNote = await this.findOne(orderId, id, actor);
    if (!stickyNote.reviewedAt) {
      stickyNote.reviewedAt = new Date();
      await this.stickyNotesRepository.save(stickyNote);
    }
    return stickyNote;
  }

  async remove(orderId: string, id: number, actor: AuthUser): Promise<void> {
    const stickyNote = await this.findOne(orderId, id, actor, 'write');
    await this.stickyNotesRepository.remove(stickyNote);
  }
}
