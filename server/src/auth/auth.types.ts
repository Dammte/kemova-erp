import type { Request } from 'express';
import { UserRole } from '../users/entities/user.entity';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  /** The store a STORE_ADMIN belongs to; null for SUPER_ADMIN. */
  storeId: string | null;
  mustChangePassword: boolean;
  /**
   * Other stores whose orders this store account may see, granted by the
   * administrator; canEdit also lets it change them. Empty for everyone else.
   */
  grants: StoreAccess[];
}

export interface StoreAccess {
  storeId: string;
  canEdit: boolean;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
  sessionId?: string;
}
