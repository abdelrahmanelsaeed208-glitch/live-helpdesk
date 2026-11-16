import { api } from '../../lib/api';

export type TicketStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';
export type TicketPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';

export interface Ticket {
  id: string;
  title: string;
  description: string;
  affectedDevice: string | null;
  businessImpact: string | null;
  stepsTried: string | null;
  status: TicketStatus;
  priority: TicketPriority;
  customerId: string;
  assignedAgentId: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
}

export interface PageResult<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasMore: boolean;
}

export interface ChatHistoryPage {
  items: ChatMessage[];
  page: number;
  limit: number;
  hasMore: boolean;
}

export const ticketsApi = {
  async list(input: {
    page: number;
    limit: number;
    status?: TicketStatus;
    priority?: TicketPriority;
    search?: string;
  }): Promise<PageResult<Ticket>> {
    const response = await api.get<PageResult<Ticket>>('/tickets', { params: input });
    return response.data;
  },
  async create(input: {
    title: string;
    description: string;
    affectedDevice?: string;
    businessImpact?: string;
    stepsTried?: string;
    priority?: TicketPriority;
    customerId?: string;
  }): Promise<Ticket> {
    const response = await api.post<Ticket>('/tickets', input);
    return response.data;
  },
  async get(ticketId: string): Promise<Ticket> {
    const response = await api.get<Ticket>(`/tickets/${ticketId}`);
    return response.data;
  },
  async updateStatus(ticketId: string, status: TicketStatus): Promise<Ticket> {
    const response = await api.patch<Ticket>(`/tickets/${ticketId}/status`, { status });
    return response.data;
  },
  async updatePriority(ticketId: string, priority: TicketPriority): Promise<Ticket> {
    const response = await api.patch<Ticket>(`/tickets/${ticketId}/priority`, { priority });
    return response.data;
  },
  async assign(ticketId: string, agentId: string): Promise<Ticket> {
    const response = await api.patch<Ticket>(`/tickets/${ticketId}/assignment`, { agentId });
    return response.data;
  },
};

export interface ChatMessage {
  id: string;
  ticketId: string;
  senderId: string;
  message: string;
  createdAt: string;
  sender: { id: string; name: string };
}

export const chatApi = {
  async history(ticketId: string, page: number, limit: number): Promise<ChatHistoryPage> {
    const response = await api.get<ChatHistoryPage>(`/chat/tickets/${ticketId}/messages`, {
      params: { page, limit },
    });
    return response.data;
  },
};
