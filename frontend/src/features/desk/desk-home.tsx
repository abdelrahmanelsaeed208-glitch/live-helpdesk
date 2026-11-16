import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAppDispatch, useAppSelector } from '../../hooks';
import { apiErrorMessage } from '../../lib/api-error';
import { signOut } from '../auth/auth-slice';
import { usersApi, type ManagedUser } from '../auth/users-api';
import { NotificationBell } from '../notifications/notification-bell';
import { ticketsApi, type Ticket, type TicketPriority, type TicketStatus } from '../tickets/tickets-api';
import { TicketDetailPanel } from '../tickets/ticket-detail-panel';

const pageSize = 12;
const subjects = [
  'Account & password',
  'Email & calendar',
  'Hardware & devices',
  'Network & Wi-Fi',
  'Access & permissions',
  'Software & applications',
  'Printing & peripherals',
  'Security concern',
  'Other IT issue',
];
const priorities: TicketPriority[] = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];
const statuses: Array<{ value: TicketStatus | ''; label: string }> = [
  { value: '', label: 'All requests' },
  { value: 'OPEN', label: 'Open' },
  { value: 'IN_PROGRESS', label: 'In progress' },
  { value: 'RESOLVED', label: 'Resolved' },
];

const dateFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

function humanize(value: string): string {
  return value.toLowerCase().replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function DeskHome() {
  const dispatch = useAppDispatch();
  const user = useAppSelector((state) => state.auth.user);
  const isAdmin = user?.role === 'ADMIN';
  const canCreateTicket = user?.role === 'CUSTOMER' || isAdmin;
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<TicketStatus | ''>('');
  const [priority, setPriority] = useState<TicketPriority | ''>('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [counts, setCounts] = useState<Record<TicketStatus, number> | null>(null);
  const [countsError, setCountsError] = useState<string | null>(null);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [customers, setCustomers] = useState<ManagedUser[]>([]);
  const [customersLoading, setCustomersLoading] = useState(false);
  const [customerError, setCustomerError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createNotice, setCreateNotice] = useState<string | null>(null);
  const [createSubject, setCreateSubject] = useState(subjects[0]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void ticketsApi.list({
      page,
      limit: pageSize,
      ...(status ? { status } : {}),
      ...(priority ? { priority } : {}),
      ...(search ? { search } : {}),
    }).then((result) => {
      if (!active) return;
      setTickets(result.items);
      setTotal(result.total);
    }).catch((requestError: unknown) => {
      if (active) setError(apiErrorMessage(requestError, 'Could not load tickets.'));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [page, priority, refreshKey, search, status]);

  useEffect(() => {
    let active = true;
    setCountsError(null);
    void Promise.all(
      (['OPEN', 'IN_PROGRESS', 'RESOLVED'] as const).map(async (ticketStatus) => {
        const result = await ticketsApi.list({ page: 1, limit: 1, status: ticketStatus });
        return [ticketStatus, result.total] as const;
      }),
    ).then((entries) => {
      if (active) setCounts(Object.fromEntries(entries) as Record<TicketStatus, number>);
    }).catch((requestError: unknown) => {
      if (active) {
        setCounts(null);
        setCountsError(apiErrorMessage(requestError, 'Could not load the request overview.'));
      }
    });
    return () => { active = false; };
  }, [refreshKey, user?.id]);

  async function openCreateForm() {
    setCreateError(null);
    setCreateNotice(null);
    setCreateOpen(true);
    if (!isAdmin || customers.length > 0) return;
    setCustomerError(null);
    setCustomersLoading(true);
    try {
      const result = await usersApi.list({ page: 1, limit: 100, role: 'CUSTOMER', isActive: true });
      setCustomers(result.items);
      if (result.items.length === 0) setCustomerError('Add an active customer account before creating a ticket.');
    } catch (requestError) {
      setCustomerError(apiErrorMessage(requestError, 'Could not load customer accounts.'));
    } finally {
      setCustomersLoading(false);
    }
  }

  function applySearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  }

  async function createTicket(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const subject = String(form.get('subject') ?? '');
    const customTitle = String(form.get('customTitle') ?? '').trim();
    const title = subject === 'Other IT issue' ? customTitle : subject;
    if (!title) {
      setCreateError('Enter a short subject for your request.');
      return;
    }

    setCreating(true);
    setCreateError(null);
    try {
      const ticket = await ticketsApi.create({
        title,
        description: String(form.get('description') ?? '').trim(),
        affectedDevice: String(form.get('affectedDevice') ?? '').trim() || undefined,
        businessImpact: String(form.get('businessImpact') ?? '').trim() || undefined,
        stepsTried: String(form.get('stepsTried') ?? '').trim() || undefined,
        priority: String(form.get('priority') ?? 'MEDIUM') as TicketPriority,
        ...(isAdmin ? { customerId: String(form.get('customerId') ?? '') } : {}),
      });
      setCreateOpen(false);
      setCreateNotice(`Request ${ticket.id.slice(0, 8)} was created successfully.`);
      setStatus('');
      setPriority('');
      setSearch('');
      setSearchInput('');
      setPage(1);
      setRefreshKey((value) => value + 1);
    } catch (requestError) {
      setCreateError(apiErrorMessage(requestError, 'Could not create this ticket.'));
    } finally {
      setCreating(false);
    }
  }

  async function logout() {
    await dispatch(signOut());
  }

  useEffect(() => {
    if (!createOpen) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setCreateOpen(false);
    }
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [createOpen]);

  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const greetingName = user?.name.trim().split(/\s+/)[0] ?? 'there';

  return (
    <main className="workspace-shell">
      <aside className="workspace-sidebar">
        <Link className="workspace-brand" to="/" aria-label="Live Helpdesk home">
          <span className="workspace-brand-mark">L</span>
          <span>live-helpdesk</span>
        </Link>
        <div className="sidebar-workspace">
          <span className="workspace-avatar">{initials(user?.name ?? 'Helpdesk')}</span>
          <span><strong>Support workspace</strong><small>{humanize(user?.role ?? 'CUSTOMER')}</small></span>
          <span className="workspace-chevron" aria-hidden="true">⌄</span>
        </div>
        <p className="sidebar-label">WORKSPACE</p>
        <nav className="sidebar-nav" aria-label="Main navigation">
          <button className={`sidebar-link ${status === '' ? 'sidebar-link-active' : ''}`} type="button" onClick={() => { setStatus(''); setPage(1); }}>
            <span className="sidebar-icon" aria-hidden="true">▦</span>Overview
          </button>
          {statuses.slice(1).map((item) => (
            <button
              className={`sidebar-link ${status === item.value ? 'sidebar-link-selected' : ''}`}
              key={item.value}
              type="button"
              onClick={() => { setStatus(item.value); setPage(1); }}
            >
              <span className="sidebar-icon" aria-hidden="true">{item.value === 'OPEN' ? '◷' : item.value === 'IN_PROGRESS' ? '↗' : '✓'}</span>
              {item.label}
              {counts && item.value && <span className="sidebar-count">{counts[item.value]}</span>}
            </button>
          ))}
        </nav>
        {isAdmin && (
          <>
            <p className="sidebar-label sidebar-label-admin">ADMINISTRATION</p>
            <nav className="sidebar-nav" aria-label="Administration">
              <Link className="sidebar-link" to="/admin/users"><span className="sidebar-icon" aria-hidden="true">♙</span>User access</Link>
            </nav>
          </>
        )}
        <div className="sidebar-bottom">
          <div className="sidebar-help"><span className="help-mark">?</span><span><strong>Need a hand?</strong><small>Our team is here to help.</small></span></div>
          <button className="sidebar-link sidebar-signout" type="button" onClick={() => void logout()}>
            <span className="sidebar-icon" aria-hidden="true">↪</span>Sign out
          </button>
        </div>
      </aside>

      <section className="workspace-main">
        <header className="workspace-topbar">
          <div className="mobile-workspace-brand"><span className="workspace-brand-mark">L</span>live-helpdesk</div>
          <div className="topbar-context"><span className="topbar-live-dot" />Support desk <span className="topbar-divider">/</span> {humanize(user?.role ?? 'CUSTOMER')}</div>
          <div className="topbar-actions">
            {user && <NotificationBell userId={user.id} onSelectTicket={setSelectedTicketId} />}
            <Link className="topbar-account" to="/account" aria-label={`Open account settings for ${user?.email}`}>
              <span className="desk-avatar">{initials(user?.name ?? 'U')}</span>
              <span className="topbar-account-copy"><strong>{user?.name}</strong><small>{user?.email}</small></span>
              <span className="account-chevron" aria-hidden="true">⌄</span>
            </Link>
          </div>
        </header>

        <div className="workspace-content">
          <div className="workspace-welcome">
            <div>
              <p className="eyebrow">YOUR SUPPORT, IN ONE PLACE</p>
              <h1>Good to see you, {greetingName}.</h1>
              <p className="welcome-description">
                {user?.role === 'CUSTOMER' ? 'Track your requests and talk with your support team.' : 'Keep every request moving with a clear view of your queue.'}
              </p>
            </div>
            {canCreateTicket && (
              <button className="primary-button create-ticket-button" type="button" onClick={() => void openCreateForm()}>
                <span aria-hidden="true">＋</span> New request
              </button>
            )}
          </div>

          {createNotice && <p className="inline-success workspace-notice" role="status">{createNotice}</p>}

          {counts && (
            <section className="overview-cards" aria-label="Ticket overview">
              {([
                ['OPEN', 'Awaiting support', '◷'],
                ['IN_PROGRESS', 'In progress', '↗'],
                ['RESOLVED', 'Resolved', '✓'],
              ] as const).map(([key, label, icon]) => (
                <button
                  className={`overview-card overview-card-${key.toLowerCase()}`}
                  key={key}
                  type="button"
                  onClick={() => { setStatus(key); setPage(1); }}
                  aria-label={`${counts[key]} ${label.toLowerCase()} tickets`}
                >
                  <span className="overview-card-icon" aria-hidden="true">{icon}</span>
                  <span className="overview-card-copy"><small>{label}</small><strong>{counts[key]}</strong></span>
                  <span className="overview-card-arrow" aria-hidden="true">↗</span>
                </button>
              ))}
            </section>
          )}
          {countsError && <p className="overview-error" role="status">{countsError}</p>}

          <section className="tickets-section" aria-labelledby="tickets-heading">
            <div className="tickets-section-heading">
              <div><p className="eyebrow">STAY IN THE LOOP</p><h2 id="tickets-heading">{status ? humanize(status) : user?.role === 'CUSTOMER' ? 'Your requests' : 'All requests'}</h2></div>
              <span className="ticket-total">{total} {total === 1 ? 'request' : 'requests'}</span>
            </div>
            <div className="tickets-toolbar">
              <form className="ticket-search" onSubmit={applySearch}>
                <label className="sr-only" htmlFor="ticket-search">Search requests</label>
                <span aria-hidden="true">⌕</span>
                <input id="ticket-search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Search by subject or details" />
                <button className="search-submit" type="submit">Search</button>
              </form>
              <label className="filter-control"><span>Status</span><select value={status} onChange={(event) => { setStatus(event.target.value as TicketStatus | ''); setPage(1); }}>{statuses.map((item) => <option value={item.value} key={item.value}>{item.label}</option>)}</select></label>
              <label className="filter-control"><span>Priority</span><select value={priority} onChange={(event) => { setPriority(event.target.value as TicketPriority | ''); setPage(1); }}><option value="">All priorities</option>{priorities.map((item) => <option value={item} key={item}>{humanize(item)}</option>)}</select></label>
            </div>

            {error && <div className="workspace-error" role="alert"><span>{error}</span><button className="text-button" type="button" onClick={() => setRefreshKey((value) => value + 1)}>Try again</button></div>}
            {loading && <div className="ticket-loading" role="status"><span className="loading-spinner" /> Loading your requests…</div>}
            {!loading && !error && tickets.length === 0 && (
              <div className="ticket-empty-state">
                <span className="empty-state-icon" aria-hidden="true">✳</span>
                <h3>{search || status || priority ? 'No requests match these filters' : 'A clear queue is a good start'}</h3>
                <p>{search || status || priority ? 'Try another search or clear a filter to see more requests.' : canCreateTicket ? 'When something needs attention, create a request and we’ll take it from there.' : 'There are no requests to show right now.'}</p>
                {search || status || priority
                  ? <button className="text-button" type="button" onClick={() => { setSearch(''); setSearchInput(''); setStatus(''); setPriority(''); setPage(1); }}>Clear filters</button>
                  : canCreateTicket && <button className="primary-button" type="button" onClick={() => void openCreateForm()}>Create your first request</button>}
              </div>
            )}
            {!loading && tickets.length > 0 && (
              <>
                <div className="ticket-list">
                  {tickets.map((ticket) => (
                    <button className="ticket-row" key={ticket.id} type="button" onClick={() => setSelectedTicketId(ticket.id)}>
                      <span className={`ticket-status-mark ticket-status-mark-${ticket.status.toLowerCase()}`} aria-hidden="true" />
                      <span className="ticket-row-main">
                        <strong>{ticket.title}</strong>
                        <span>{ticket.description}</span>
                        <small>#{ticket.id.slice(0, 8)} <span aria-hidden="true">·</span> Updated {dateFormatter.format(new Date(ticket.updatedAt))}</small>
                      </span>
                      <span className={`status-pill status-${ticket.status.toLowerCase()}`}>{humanize(ticket.status)}</span>
                      <span className={`priority-pill priority-${ticket.priority.toLowerCase()}`}>{humanize(ticket.priority)}</span>
                      <span className="ticket-row-date">{dateFormatter.format(new Date(ticket.createdAt))}</span>
                      <span className="ticket-row-arrow" aria-hidden="true">→</span>
                    </button>
                  ))}
                </div>
                <footer className="ticket-pagination workspace-pagination">
                  <span>Showing {total === 0 ? 0 : (page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total}</span>
                  <div>
                    <button className="pagination-button" type="button" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)}>Previous</button>
                    <span>Page {page} of {pageCount}</span>
                    <button className="pagination-button" type="button" disabled={page >= pageCount || loading} onClick={() => setPage((value) => value + 1)}>Next</button>
                  </div>
                </footer>
              </>
            )}
          </section>
          <footer className="workspace-footer"><span>Live Helpdesk</span><span>Thoughtful support, from start to solved.</span></footer>
        </div>
      </section>

      {selectedTicketId && (
        <TicketDetailPanel
          ticketId={selectedTicketId}
          userId={user?.id ?? ''}
          userRole={user?.role ?? ''}
          onClose={() => setSelectedTicketId(null)}
          onUpdated={() => setRefreshKey((value) => value + 1)}
        />
      )}

      {createOpen && (
        <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setCreateOpen(false); }}>
          <section className="create-dialog" role="dialog" aria-modal="true" aria-labelledby="create-dialog-heading">
            <header className="dialog-header">
              <div><p className="eyebrow">LET’S GET THIS SORTED</p><h2 id="create-dialog-heading">Create a support request</h2><p>Share a few details so the right person can help.</p></div>
              <button className="icon-button dialog-close" type="button" aria-label="Close" onClick={() => setCreateOpen(false)}>×</button>
            </header>
            <form className="create-ticket-form" onSubmit={(event) => void createTicket(event)}>
              {isAdmin && (
                <label>Customer
                  <select name="customerId" required defaultValue="" disabled={customersLoading || customers.length === 0}>
                    <option value="" disabled>{customersLoading ? 'Loading customers…' : customerError ? 'Customer list unavailable' : customers.length === 0 ? 'No active customers' : 'Select a customer'}</option>
                    {customers.map((customer) => <option value={customer.id} key={customer.id}>{customer.name} · {customer.email}</option>)}
                  </select>
                </label>
              )}
              <label>What do you need help with?
                <select name="subject" required value={createSubject} onChange={(event) => setCreateSubject(event.target.value)}>
                  {subjects.map((subject) => <option value={subject} key={subject}>{subject}</option>)}
                </select>
              </label>
              {createSubject === 'Other IT issue' && <label>Request title
                <input name="customTitle" maxLength={200} minLength={5} required placeholder="Add a short, specific title" />
              </label>}
              <label>Describe the issue
                <textarea name="description" rows={4} minLength={10} maxLength={5000} required placeholder="What happened, and what were you trying to do?" />
              </label>
              <div className="form-grid-two">
                <label>Importance
                  <select name="priority" defaultValue="MEDIUM">{priorities.map((item) => <option value={item} key={item}>{humanize(item)}</option>)}</select>
                </label>
                <label>Affected device or service
                  <input name="affectedDevice" maxLength={160} placeholder="e.g. Laptop or Outlook" />
                </label>
              </div>
              <label>How does this affect your work?
                <textarea name="businessImpact" rows={2} maxLength={1000} placeholder="Optional" />
              </label>
              <label>What have you tried so far?
                <textarea name="stepsTried" rows={2} maxLength={1000} placeholder="Optional" />
              </label>
              {customerError && <p className="inline-error" role="alert">{customerError}</p>}
              {createError && <p className="inline-error" role="alert">{createError}</p>}
              <footer className="dialog-actions">
                <button className="text-button" type="button" onClick={() => setCreateOpen(false)}>Cancel</button>
                <button className="primary-button" type="submit" disabled={creating || Boolean(customerError) || customersLoading || (isAdmin && customers.length === 0)}>
                  {creating ? 'Sending request…' : 'Submit request'}<span aria-hidden="true">→</span>
                </button>
              </footer>
            </form>
          </section>
        </div>
      )}
    </main>
  );
}
