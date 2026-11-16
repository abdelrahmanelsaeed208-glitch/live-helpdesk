import { api } from '../../lib/api';
import type { HelpdeskUser } from './auth-api';

export type UserRole = HelpdeskUser['role'];

export interface ManagedUser extends HelpdeskUser {
  isActive: boolean;
}

export interface UserList {
  items: ManagedUser[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasMore: boolean;
}

export const usersApi = {
  async list(input: {
    page: number;
    limit: number;
    role?: UserRole;
    isActive?: boolean;
    search?: string;
  }): Promise<UserList> {
    const response = await api.get<UserList>('/auth/users', { params: input });
    return response.data;
  },
  async update(userId: string, input: { role?: UserRole; isActive?: boolean }): Promise<ManagedUser> {
    const response = await api.patch<ManagedUser>(`/auth/users/${userId}`, input);
    return response.data;
  },
};
