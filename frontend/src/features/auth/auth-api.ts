import { api } from '../../lib/api';

export interface HelpdeskUser {
  id: string;
  name: string;
  email: string;
  role: string;
  createdAt: string;
  updatedAt: string;
}

interface AuthResponse {
  user: HelpdeskUser;
}

export interface ProfileUpdate {
  currentPassword: string;
  name?: string;
  email?: string;
  newPassword?: string;
}

export interface Credentials {
  email: string;
  password: string;
}

export interface Registration extends Credentials {
  name: string;
}

export const authApi = {
  async login(credentials: Credentials): Promise<AuthResponse> {
    const response = await api.post<AuthResponse>('/auth/login', credentials);
    return response.data;
  },
  async register(input: Registration): Promise<AuthResponse> {
    const response = await api.post<AuthResponse>('/auth/register', input);
    return response.data;
  },
  async currentUser(): Promise<HelpdeskUser> {
    const response = await api.get<{ user: HelpdeskUser }>('/auth/me');
    return response.data.user;
  },
  async updateProfile(input: ProfileUpdate): Promise<HelpdeskUser> {
    const response = await api.patch<{ user: HelpdeskUser }>('/auth/profile', input);
    return response.data.user;
  },
  async logout(): Promise<void> {
    await api.post('/auth/logout');
  },
};
