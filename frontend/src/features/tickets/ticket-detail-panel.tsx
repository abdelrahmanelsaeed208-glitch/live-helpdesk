import { useEffect, useState } from 'react';
import { apiErrorMessage } from '../../lib/api-error';
import { usersApi, type ManagedUser } from '../auth/users-api';
import { ChatPanel } from '../chat/chat-panel';
import { ticketsApi, type Ticket, type TicketPriority, type TicketStatus } from './tickets-api';

type TicketDetailPanelProps = {
  ticketId: string;
  userId: string;
  userRole: string;
  onClose: () => void;
  onUpdated: () => void;
};

const priorities: TicketPriority[] = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];
const dateFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function label(value: string): string {
  return value.toLowerCase().replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function allowedStatuses(status: TicketStatus, isAdmin: boolean): TicketStatus[] {
  if (status === 'OPEN') return ['IN_PROGRESS'];
  if (status === 'IN_PROGRESS') return ['RESOLVED'];
  return isAdmin ? ['IN_PROGRESS'] : [];
}

export function TicketDetailPanel({ ticketId, userId, userRole, onClose, onUpdated }: TicketDetailPanelProps) {
  const isAdmin = userRole === 'ADMIN';
  const canManage = isAdmin || userRole === 'AGENT';
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [agents, setAgents] = useState<ManagedUser[]>([]);
  const [agentsLoading, setAgentsLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [agentError, setAgentError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void ticketsApi.get(ticketId).then((result) => {
      if (active) setTicket(result);
    }).catch((requestError: unknown) => {
      if (active) setError(apiErrorMessage(requestError, 'Could not load this request.'));
    }).finally(() => {
      if (active) setLoading(false);
    });

    if (isAdmin) {
      setAgentsLoading(true);
      void usersApi.list({ page: 1, limit: 100, role: 'AGENT', isActive: true }).then((result) => {
        if (active) setAgents(result.items);
      }).catch((requestError: unknown) => {
        if (active) setAgentError(apiErrorMessage(requestError, 'Could not load available agents.'));
      }).finally(() => {
        if (active) setAgentsLoading(false);
      });
    }
    return () => { active = false; };
  }, [isAdmin, ticketId]);

  useEffect(() => {
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);

  async function updateTicket(update: () => Promise<Ticket>) {
    setSaving(true);
    setError(null);
    try {
      const updated = await update();
      setTicket(updated);
      onUpdated();
    } catch (requestError) {
      setError(apiErrorMessage(requestError, 'Could not update this request.'));
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="dialog-backdrop">
        <section className="ticket-detail-dialog ticket-detail-loading" role="dialog" aria-modal="true" aria-label="Request details">
          <button className="icon-button dialog-close" type="button" aria-label="Close request details" onClick={onClose}>×</button>
          <span className="loading-spinner" /> Loading request…
        </section>
      </div>
    );
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="ticket-detail-dialog" role="dialog" aria-modal="true" aria-labelledby="ticket-detail-heading">
        <header className="ticket-detail-header">
          <div><button className="back-to-requests" type="button" onClick={onClose}>← Back to requests</button><p className="eyebrow">REQUEST #{ticketId.slice(0, 8)}</p><h2 id="ticket-detail-heading">{ticket?.title ?? 'Request details'}</h2></div>
          <button className="icon-button dialog-close" type="button" aria-label="Close request details" onClick={onClose}>×</button>
        </header>
        {error && <p className="inline-error detail-error" role="alert">{error}</p>}
        {!ticket && !error && <p className="muted-message">This request could not be found.</p>}
        {ticket && (
          <div className="ticket-detail-layout">
            <div className="ticket-detail-main">
              <section className="detail-description">
                <div className="detail-heading"><h3>Issue details</h3><span className={`status-pill status-${ticket.status.toLowerCase()}`}>{label(ticket.status)}</span></div>
                <p>{ticket.description}</p>
                <dl className="detail-facts">
                  <div><dt>Created</dt><dd>{dateFormatter.format(new Date(ticket.createdAt))}</dd></div>
                  <div><dt>Last updated</dt><dd>{dateFormatter.format(new Date(ticket.updatedAt))}</dd></div>
                  {ticket.affectedDevice && <div><dt>Device or service</dt><dd>{ticket.affectedDevice}</dd></div>}
                  {ticket.businessImpact && <div><dt>Impact</dt><dd>{ticket.businessImpact}</dd></div>}
                  {ticket.stepsTried && <div><dt>Tried already</dt><dd>{ticket.stepsTried}</dd></div>}
                </dl>
              </section>
              {canManage && (
                <section className="detail-controls" aria-label="Request controls">
                  <label>Priority
                    <select value={ticket.priority} disabled={saving} onChange={(event) => void updateTicket(() => ticketsApi.updatePriority(ticket.id, event.target.value as TicketPriority))}>
                      {priorities.map((priority) => <option value={priority} key={priority}>{label(priority)}</option>)}
                    </select>
                  </label>
                  {allowedStatuses(ticket.status, isAdmin).length > 0 && (
                    <label>Update status
                      <select value="" disabled={saving} onChange={(event) => {
                        const nextStatus = event.target.value as TicketStatus;
                        if (nextStatus) void updateTicket(() => ticketsApi.updateStatus(ticket.id, nextStatus));
                      }}>
                        <option value="">Choose next status</option>
                        {allowedStatuses(ticket.status, isAdmin).map((nextStatus) => <option value={nextStatus} key={nextStatus}>{label(nextStatus)}</option>)}
                      </select>
                    </label>
                  )}
                  {isAdmin && (
                    <label>Assigned agent
                      <select
                        value={ticket.assignedAgentId ?? ''}
                        disabled={saving || agentsLoading || agents.length === 0}
                        onChange={(event) => {
                          const agentId = event.target.value;
                          if (agentId && agentId !== ticket.assignedAgentId) void updateTicket(() => ticketsApi.assign(ticket.id, agentId));
                        }}
                      >
                        <option value="" disabled>{agentsLoading ? 'Loading agents…' : ticket.assignedAgentId ? 'Current agent unavailable' : 'Select an agent'}</option>
                        {agents.map((agent) => <option value={agent.id} key={agent.id}>{agent.name}</option>)}
                      </select>
                    </label>
                  )}
                  {agentError && <p className="inline-error" role="alert">{agentError}</p>}
                </section>
              )}
            </div>
            <ChatPanel ticket={ticket} userId={userId} />
          </div>
        )}
      </section>
    </div>
  );
}
