import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash, randomBytes } from 'crypto';
import { IsNull, Not, Repository } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { StoreGrant } from '../stores/entities/store-grant.entity';
import { User, UserRole } from '../users/entities/user.entity';
import {
  LOCKOUT_MS,
  MAX_FAILED_LOGINS,
  SESSION_ABSOLUTE_MS,
  SESSION_IDLE_MS,
  SESSION_TOUCH_MS,
} from './auth.constants';
import { AuthUser, StoreAccess } from './auth.types';
import { Session } from './entities/session.entity';
import { PasswordService } from './password.service';

const INVALID_CREDENTIALS = 'Usuario o contraseña incorrectos';

export interface ClientInfo {
  ip?: string | null;
  userAgent?: string | null;
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function toAuthUser(user: User, grants: StoreAccess[] = []): AuthUser {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    storeId: user.storeId ?? null,
    mustChangePassword: user.mustChangePassword,
    grants,
  };
}

/** Active user whose store, if any, is also active. */
function canSignIn(user: User): boolean {
  return user.isActive && (!user.store || user.store.isActive);
}

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Session) private readonly sessions: Repository<Session>,
    private readonly passwords: PasswordService,
    private readonly audit: AuditService,
  ) {}

  private findUserWithSecrets(where: Partial<User>) {
    return this.users
      .createQueryBuilder('u')
      .leftJoinAndSelect('u.store', 'store')
      .addSelect(['u.passwordHash', 'u.failedLoginCount', 'u.lockedUntil'])
      .where(where)
      .getOne();
  }

  /**
   * The account behind what was typed in «Email o usuario»: an email when it
   * has an «@», otherwise the username, both without regard to case.
   */
  private findByLogin(login: string) {
    const value = login.trim().toLowerCase();
    if (value.includes('@')) return this.findUserWithSecrets({ email: value });
    return this.users
      .createQueryBuilder('u')
      .leftJoinAndSelect('u.store', 'store')
      .addSelect(['u.passwordHash', 'u.failedLoginCount', 'u.lockedUntil'])
      .where('LOWER(u.username) = :value', { value })
      .getOne();
  }

  /**
   * Checks the credentials and opens a session. Every failure returns the same
   * message so the response does not reveal whether the account exists.
   */
  async login(
    login: string,
    password: string,
    client: ClientInfo,
  ): Promise<{ token: string; user: AuthUser; expiresAt: Date }> {
    const user = await this.findByLogin(login);
    const now = new Date();

    if (user?.lockedUntil && user.lockedUntil > now) {
      // Still spend the hashing time so a locked account is not distinguishable.
      await this.passwords.verify(null, password);
      await this.audit.record({
        action: 'AUTH_LOGIN_LOCKED',
        actorUserId: user.id,
        entityType: 'user',
        entityId: user.id,
        ip: client.ip,
      });
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    const ok = await this.passwords.verify(user?.passwordHash, password);

    if (!user || !ok || !canSignIn(user) || !user.passwordHash) {
      if (user) {
        const failed = (user.failedLoginCount ?? 0) + 1;
        const lock = failed >= MAX_FAILED_LOGINS;
        await this.users.update(user.id, {
          failedLoginCount: lock ? 0 : failed,
          lockedUntil: lock ? new Date(now.getTime() + LOCKOUT_MS) : null,
        });
      }
      await this.audit.record({
        action: 'AUTH_LOGIN_FAILED',
        actorUserId: user?.id ?? null,
        entityType: 'user',
        entityId: user?.id,
        ip: client.ip,
        metadata: user
          ? {
              reason: !user.isActive
                ? 'inactive'
                : !canSignIn(user)
                  ? 'store_inactive'
                  : 'password',
            }
          : { reason: 'unknown_email' },
      });
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    const updates: Partial<User> = {
      failedLoginCount: 0,
      lockedUntil: null,
      lastLoginAt: now,
    };
    if (this.passwords.needsRehash(user.passwordHash)) {
      updates.passwordHash = await this.passwords.hash(password);
    }
    await this.users.update(user.id, updates);

    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(now.getTime() + SESSION_ABSOLUTE_MS);
    await this.sessions.insert({
      tokenHash: hashToken(token),
      userId: user.id,
      lastSeenAt: now,
      expiresAt,
      ip: client.ip?.slice(0, 64) ?? null,
      userAgent: client.userAgent?.slice(0, 255) ?? null,
    });
    await this.audit.record({
      action: 'AUTH_LOGIN_SUCCEEDED',
      actorUserId: user.id,
      entityType: 'user',
      entityId: user.id,
      ip: client.ip,
    });
    return { token, user: toAuthUser(user), expiresAt };
  }

  /** Resolves a session token to its user, or null if it is not valid any more. */
  async validateSession(
    token: string,
  ): Promise<{ user: AuthUser; sessionId: string; endsAt: Date } | null> {
    if (!token || token.length > 128) return null;
    const session = await this.sessions.findOne({
      where: { tokenHash: hashToken(token), revokedAt: IsNull() },
      relations: ['user', 'user.store'],
    });
    if (!session || !session.user) return null;

    const now = Date.now();
    if (
      session.expiresAt.getTime() <= now ||
      session.lastSeenAt.getTime() + SESSION_IDLE_MS <= now ||
      !canSignIn(session.user)
    ) {
      return null;
    }
    let lastSeen = session.lastSeenAt.getTime();
    if (now - lastSeen > SESSION_TOUCH_MS) {
      await this.sessions.update(session.id, { lastSeenAt: new Date(now) });
      lastSeen = now;
    }
    return {
      user: toAuthUser(session.user, await this.grantsOf(session.user)),
      sessionId: session.id,
      // Whichever comes first: the absolute limit or the idle one.
      endsAt: new Date(
        Math.min(session.expiresAt.getTime(), lastSeen + SESSION_IDLE_MS),
      ),
    };
  }

  /** The other stores a store account was granted, while they are active. */
  private async grantsOf(user: User): Promise<StoreAccess[]> {
    if (user.role !== UserRole.STORE_ADMIN || !user.storeId) return [];
    const rows = await this.users.manager
      .getRepository(StoreGrant)
      .createQueryBuilder('g')
      .innerJoin('g.ownerStore', 's', 's."isActive"')
      .select(['g.ownerStoreId', 'g.canEdit'])
      .where('g.granteeStoreId = :storeId', { storeId: user.storeId })
      .getMany();
    return rows.map((g) => ({ storeId: g.ownerStoreId, canEdit: g.canEdit }));
  }

  async logout(
    sessionId: string,
    userId: string,
    client: ClientInfo,
  ): Promise<void> {
    await this.sessions.update(
      { id: sessionId, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
    await this.audit.record({
      action: 'AUTH_LOGOUT',
      actorUserId: userId,
      entityType: 'user',
      entityId: userId,
      ip: client.ip,
    });
  }

  async changePassword(
    userId: string,
    currentSessionId: string,
    currentPassword: string,
    newPassword: string,
    client: ClientInfo,
  ): Promise<void> {
    const user = await this.findUserWithSecrets({ id: userId });
    if (
      !user ||
      !(await this.passwords.verify(user.passwordHash, currentPassword))
    ) {
      throw new UnauthorizedException('La contraseña actual no es correcta');
    }
    if (currentPassword === newPassword) {
      throw new BadRequestException(
        'La nueva contraseña debe ser distinta de la actual',
      );
    }
    await this.users.update(user.id, {
      passwordHash: await this.passwords.hash(newPassword),
      mustChangePassword: false,
      passwordChangedAt: new Date(),
    });
    // Sign out every other device.
    await this.sessions.update(
      { userId: user.id, revokedAt: IsNull(), id: Not(currentSessionId) },
      { revokedAt: new Date() },
    );
    await this.audit.record({
      action: 'AUTH_PASSWORD_CHANGED',
      actorUserId: user.id,
      entityType: 'user',
      entityId: user.id,
      ip: client.ip,
    });
  }

  /**
   * «Mi cuenta»: the user's own name and email. The email is also the login,
   * so changing it asks for the current password and must be free.
   */
  async updateProfile(
    userId: string,
    dto: { fullName?: string; email?: string; currentPassword?: string },
    client: ClientInfo,
  ): Promise<{ fullName: string; email: string }> {
    const user = await this.findUserWithSecrets({ id: userId });
    if (!user) throw new UnauthorizedException();
    const changes: string[] = [];
    if (dto.fullName !== undefined && dto.fullName !== user.fullName) {
      user.fullName = dto.fullName;
      changes.push('fullName');
    }
    if (dto.email !== undefined && dto.email !== user.email) {
      if (
        !dto.currentPassword ||
        !(await this.passwords.verify(user.passwordHash, dto.currentPassword))
      ) {
        throw new UnauthorizedException(
          'Para cambiar el email escribe tu contraseña actual',
        );
      }
      if (await this.users.exists({ where: { email: dto.email } })) {
        throw new ConflictException('Ya existe un usuario con ese email');
      }
      user.email = dto.email;
      changes.push('email');
    }
    if (changes.length) {
      await this.users.update(user.id, {
        fullName: user.fullName,
        email: user.email,
      });
      await this.audit.record({
        action: 'AUTH_PROFILE_UPDATED',
        actorUserId: user.id,
        entityType: 'user',
        entityId: user.id,
        ip: client.ip,
        metadata: { fields: changes },
      });
    }
    return { fullName: user.fullName, email: user.email };
  }

  /** «Cerrar sesión en todos los equipos»: this one included. */
  async logoutEverywhere(userId: string, client: ClientInfo): Promise<void> {
    await this.revokeAllSessions(userId);
    await this.audit.record({
      action: 'AUTH_LOGOUT_ALL',
      actorUserId: userId,
      entityType: 'user',
      entityId: userId,
      ip: client.ip,
    });
  }

  async revokeAllSessions(userId: string): Promise<void> {
    await this.sessions.update(
      { userId, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
  }
}
