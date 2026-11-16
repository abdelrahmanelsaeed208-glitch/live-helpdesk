import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAppSelector } from '../../hooks';
import { apiErrorMessage } from '../../lib/api-error';
import { usersApi, type ManagedUser, type UserRole } from './users-api';

const roles: UserRole[] = ['CUSTOMER', 'AGENT', 'ADMIN'];

function roleLabel(role: UserRole): string {
  return role.toLowerCase().replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function UserManagementPage() {
  const currentUser = useAppSelector((state) => state.auth.user);
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<UserRole | ''>('');
  const [activeFilter, setActiveFilter] = useState<'' | 'true' | 'false'>('');
  const [loading, setLoading] = useState(true);
  const [savingUserId, setSavingUserId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void usersApi.list({
      page,
      limit: 20,
      ...(roleFilter ? { role: roleFilter } : {}),
      ...(activeFilter ? { isActive: activeFilter === 'true' } : {}),
      ...(search ? { search } : {}),
    }).then((result) => {
      if (!active) return;
      setUsers(result.items);
      setTotal(result.total);
      setTotalPages(result.totalPages);
    }).catch((requestError: unknown) => {
      if (active) setError(apiErrorMessage(requestError, 'Could not load user accounts.'));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [activeFilter, page, roleFilter, search]);

  function applySearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  }

  async function updateUser(userId: string, changes: { role?: UserRole; isActive?: boolean }) {
    setSavingUserId(userId);
    setError(null);
    setNotice(null);
    try {
      const updated = await usersApi.update(userId, changes);
      setUsers((current) => current.map((user) => user.id === updated.id ? updated : user));
      setNotice(`Updated access for ${updated.name}.`);
    } catch (requestError) {
      setError(apiErrorMessage(requestError, 'Could not update this account.'));
    } finally {
      setSavingUserId(null);
    }
  }

  return (
    <main className="settings-shell">
      <header className="desk-header">
        <Link className="brand-lockup" to="/"><span className="brand-mark">l</span><span>live-helpdesk</span></Link>
        <nav className="workspace-links" aria-label="Workspace navigation">
          <Link to="/">Tickets</Link>
          <Link to="/account">My account</Link>
        </nav>
      </header>
      <section className="settings-content">
        <div className="desk-title-row">
          <div>
            <p className="eyebrow">ADMIN / ACCESS CONTROL</p>
            <h1>User management</h1>
            <p>Assign roles and control which accounts can access the helpdesk.</p>
          </div>
          <span className="availability">{total} accounts</span>
        </div>
        <section className="settings-card user-management-card" aria-label="Manage user accounts">
          <form className="user-filters" onSubmit={applySearch}>
            <label>Search accounts
              <span className="search-control">
                <input value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Name or email" />
                <button className="text-button" type="submit">Search</button>
              </span>
            </label>
            <label>Role
              <select value={roleFilter} onChange={(event) => { setPage(1); setRoleFilter(event.target.value as UserRole | ''); }}>
                <option value="">All roles</option>
                {roles.map((role) => <option value={role} key={role}>{roleLabel(role)}</option>)}
              </select>
            </label>
            <label>Account status
              <select value={activeFilter} onChange={(event) => { setPage(1); setActiveFilter(event.target.value as '' | 'true' | 'false'); }}>
                <option value="">All statuses</option>
                <option value="true">Active</option>
                <option value="false">Disabled</option>
              </select>
            </label>
          </form>
          {error && <p className="inline-error" role="alert">{error}</p>}
          {notice && <p className="inline-success" role="status">{notice}</p>}
          {loading && <p className="muted-message">Loading accounts…</p>}
          {!loading && !error && users.length === 0 && <p className="muted-message">No accounts match your filters.</p>}
          <div className="managed-user-list">
            {users.map((user) => {
              const isCurrentAdmin = user.id === currentUser?.id;
              const saving = savingUserId === user.id;
              return (
                <article className="managed-user-row" key={user.id}>
                  <div className="managed-user-identity">
                    <span className="desk-avatar">{user.name.slice(0, 1).toUpperCase()}</span>
                    <span><strong>{user.name}{isCurrentAdmin ? ' (you)' : ''}</strong><small>{user.email}</small></span>
                  </div>
                  <label>Role
                    <select
                      aria-label={`Role for ${user.name}`}
                      value={user.role}
                      disabled={saving || isCurrentAdmin}
                      onChange={(event) => void updateUser(user.id, { role: event.target.value as UserRole })}
                    >
                      {roles.map((role) => <option value={role} key={role}>{roleLabel(role)}</option>)}
                    </select>
                  </label>
                  <span className={`account-status ${user.isActive ? 'account-status-active' : ''}`}>
                    {user.isActive ? 'Active' : 'Disabled'}
                  </span>
                  <button
                    className={user.isActive ? 'text-button danger-button' : 'text-button'}
                    type="button"
                    disabled={saving || isCurrentAdmin}
                    onClick={() => void updateUser(user.id, { isActive: !user.isActive })}
                  >
                    {saving ? 'Saving…' : user.isActive ? 'Disable' : 'Enable'}
                  </button>
                </article>
              );
            })}
          </div>
          <footer className="ticket-pagination">
            <button className="text-button" type="button" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)}>Previous</button>
            <span>Page {page} of {Math.max(totalPages, 1)}</span>
            <button className="text-button" type="button" disabled={page >= totalPages || loading} onClick={() => setPage((value) => value + 1)}>Next</button>
          </footer>
        </section>
      </section>
    </main>
  );
}
