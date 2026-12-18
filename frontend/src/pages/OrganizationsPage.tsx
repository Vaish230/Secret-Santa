import type {
  OrganizationInvitation,
  OrganizationMember,
  OrganizationRole,
  OrganizationSummary,
} from '@sss/shared';
import {
  Building2,
  Check,
  MailPlus,
  Plus,
  Settings,
  Shield,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiDelete, apiGet, apiPatch, apiPost } from '../api/client';
import { Button } from '../components/ui/Button';
import { Badge, Card } from '../components/ui/Card';
import { InputField, SelectField, TextAreaField } from '../components/ui/Input';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/StateDisplay';

type OrgTab = 'members' | 'invitations' | 'settings';

const roleLabel = (role: string) => role === 'organisation-administrator'
  ? 'Group Admin'
  : role === 'event-organizer' ? 'Host' : role === 'participant' ? 'Participant' : role;

export const OrganizationsPage = () => {
  const [orgs, setOrgs] = useState<OrganizationSummary[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<OrgTab>('members');
  const [members, setMembers] = useState<OrganizationMember[]>([]);
  const [invitations, setInvitations] = useState<OrganizationInvitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create org state
  const [newOrgName, setNewOrgName] = useState('');
  const [newOrgDesc, setNewOrgDesc] = useState('');

  // Accept invite state
  const [acceptOrgId, setAcceptOrgId] = useState('');
  const [acceptInviteId, setAcceptInviteId] = useState('');

  // Invite member state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<OrganizationRole>('participant');

  // Settings edit state
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [allowSelfJoin, setAllowSelfJoin] = useState(false);
  const [requireApproval, setRequireApproval] = useState(false);

  const selectedOrg = orgs.find((o) => o.id === selectedOrgId);
  const isAdmin = selectedOrg?.role === 'organisation-administrator';

  const syncSettingsForm = useCallback((org: OrganizationSummary) => {
    setEditName(org.name);
    setEditDesc(org.description ?? '');
    setAllowSelfJoin(org.settings.allowSelfJoinByDomain);
    setRequireApproval(org.settings.requireApprovalForEvents);
  }, []);

  const refreshOrganizations = useCallback(async () => {
    const list = await apiGet<OrganizationSummary[]>('/orgs');
    setOrgs(list);
    const first = list[0];
    if (first) {
      setSelectedOrgId((prev) => prev || first.id);
      syncSettingsForm(first);
    }
  }, [syncSettingsForm]);

  useEffect(() => {
    let active = true;
    apiGet<OrganizationSummary[]>('/orgs')
      .then((list) => {
        if (!active) return;
        setOrgs(list);
        const first = list[0];
        if (first) {
          setSelectedOrgId((prev) => prev || first.id);
          syncSettingsForm(first);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load groups.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [syncSettingsForm]);

  useEffect(() => {
    if (!selectedOrg) return;
    let active = true;
    apiGet<OrganizationMember[]>(`/orgs/${selectedOrg.id}/members`)
      .then((memberList) => {
        if (!active) return;
        setMembers(memberList);
        if (selectedOrg.role === 'organisation-administrator') {
          return apiGet<OrganizationInvitation[]>(`/orgs/${selectedOrg.id}/invitations`);
        }
        return [] as OrganizationInvitation[];
      })
      .then((inviteList) => {
        if (active && inviteList) setInvitations(inviteList);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load group details.');
      });
    return () => {
      active = false;
    };
  }, [selectedOrg]);

  const handleCreateOrg = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const created = await apiPost<OrganizationSummary>('/orgs', {
        name: newOrgName.trim(),
        ...(newOrgDesc.trim() ? { description: newOrgDesc.trim() } : {}),
      });
      setOrgs((prev) => [created, ...prev]);
      setSelectedOrgId(created.id);
      setNewOrgName('');
      setNewOrgDesc('');
      setNotice(`Group "${created.name}" created.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create group.');
    }
  };

  const handleAcceptInvite = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiPost('/orgs/invitations/accept', {
        orgId: acceptOrgId.trim(),
        inviteId: acceptInviteId.trim(),
      });
      setAcceptOrgId('');
      setAcceptInviteId('');
      setNotice('Invitation accepted. Loading your groups…');
      await refreshOrganizations();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to accept invitation.');
    }
  };

  const handleSendInvite = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedOrg) return;
    setError(null);
    setNotice(null);
    try {
      const created = await apiPost<OrganizationInvitation>(
        `/orgs/${selectedOrg.id}/invitations`,
        { email: inviteEmail.trim(), role: inviteRole },
      );
      setInvitations((prev) => [created, ...prev]);
      setInviteEmail('');
      setNotice(`Invitation created for ${created.email} (Invite ID: ${created.id}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send invitation.');
    }
  };

  const handleRoleChange = async (userId: string, role: OrganizationRole) => {
    if (!selectedOrg) return;
    setError(null);
    try {
      const updated = await apiPatch<OrganizationMember>(
        `/orgs/${selectedOrg.id}/members/${userId}`,
        { role },
      );
      setMembers((prev) => prev.map((m) => (m.userId === userId ? updated : m)));
      setNotice('Member role updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update member role.');
    }
  };

  const handleRemoveMember = async (userId: string) => {
    if (!selectedOrg) return;
    setError(null);
    try {
      await apiDelete(`/orgs/${selectedOrg.id}/members/${userId}`);
      setMembers((prev) => prev.filter((m) => m.userId !== userId));
      setNotice('Member removed from group.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove member.');
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    if (!selectedOrg) return;
    setError(null);
    try {
      await apiDelete(`/orgs/${selectedOrg.id}/invitations/${inviteId}`);
      setInvitations((prev) =>
        prev.map((inv) => (inv.id === inviteId ? { ...inv, status: 'REVOKED' } : inv)),
      );
      setNotice('Invitation revoked.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke invitation.');
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedOrg) return;
    setError(null);
    setNotice(null);
    try {
      const updated = await apiPatch<OrganizationSummary>(`/orgs/${selectedOrg.id}`, {
        name: editName.trim(),
        description: editDesc.trim(),
        settings: {
          allowSelfJoinByDomain: allowSelfJoin,
          requireApprovalForEvents: requireApproval,
        },
      });
      setOrgs((prev) => prev.map((o) => (o.id === updated.id ? { ...updated, role: o.role } : o)));
      setNotice('Group settings updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update settings.');
    }
  };

  return (
    <div className="sss-animate-in" style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <div className="sss-page-header" style={{ marginBottom: 0 }}>
        <div>
          <h1 className="sss-page-title">
            <Building2 size={27} />
            <span>Groups</span>
          </h1>
          <p className="sss-page-subtitle">
            Create a group for your company, friends, or family and invite everyone to take part.
          </p>
        </div>
      </div>

      {error && <ErrorState message={error} />}
      {notice && (
        <Card style={{ padding: '0.85rem 1.25rem', background: 'var(--color-pine-50)' }}>
          <span style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--color-pine-600)' }}>
            <Check size={15} style={{ verticalAlign: 'middle', marginRight: 6 }} />
            {notice}
          </span>
        </Card>
      )}

      <div className="sss-grid-2" style={{ alignItems: 'start' }}>
        <Card>
          <h2 style={{ fontSize: 'var(--text-lg)', color: 'var(--color-navy-900)', marginBottom: '0.9rem' }}>
            Create Group
          </h2>
          <form onSubmit={handleCreateOrg} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <InputField
              id="new-org-name"
              label="Group Name"
              placeholder="Office team, Friends, or Family"
              value={newOrgName}
              onChange={(e) => setNewOrgName(e.target.value)}
              required
            />
            <TextAreaField
              id="new-org-desc"
              label="Description"
              rows={2}
              placeholder="Annual winter gift exchange workspace"
              value={newOrgDesc}
              onChange={(e) => setNewOrgDesc(e.target.value)}
            />
            <Button type="submit" variant="primary">
              <Plus size={16} />
              <span>Create Group</span>
            </Button>
          </form>
        </Card>

        <Card>
          <h2 style={{ fontSize: 'var(--text-lg)', color: 'var(--color-navy-900)', marginBottom: '0.9rem' }}>
            Accept Group Invitation
          </h2>
          <form onSubmit={handleAcceptInvite} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <InputField
              id="accept-org-id"
              label="Group ID"
              placeholder="Enter the group ID from your invitation"
              value={acceptOrgId}
              onChange={(e) => setAcceptOrgId(e.target.value)}
              required
            />
            <InputField
              id="accept-invite-id"
              label="Invitation ID"
              placeholder="inv_..."
              value={acceptInviteId}
              onChange={(e) => setAcceptInviteId(e.target.value)}
              required
            />
            <Button type="submit" variant="navy">
              <UserPlus size={16} />
              <span>Accept Invitation</span>
            </Button>
          </form>
        </Card>
      </div>

      {loading ? (
        <LoadingState label="Loading your groups…" />
      ) : orgs.length === 0 ? (
        <EmptyState
          title="No groups yet"
          description="Create a group for your office, friends, or family, or accept an invitation to join one."
        />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
            {orgs.map((org) => (
              <button
                key={org.id}
                type="button"
                onClick={() => {
                  setSelectedOrgId(org.id);
                  syncSettingsForm(org);
                }}
                className={`sss-btn ${selectedOrgId === org.id ? 'sss-btn-navy' : 'sss-btn-outline'}`}
              >
                <Building2 size={15} />
                <span>{org.name}</span>
              </button>
            ))}
          </div>

          {selectedOrg && (
            <Card>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
                <div>
                  <h2 style={{ fontSize: 'var(--text-xl)', color: 'var(--color-navy-900)' }}>
                    {selectedOrg.name}
                  </h2>
                    <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-500)' }}>
                      Budget currency: {selectedOrg.settings.defaultBudgetCurrency}
                    </p>
                </div>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  {selectedOrg.role && (
                    <Badge tone="navy">
                      <Shield size={12} /> {roleLabel(selectedOrg.role)}
                    </Badge>
                  )}
                  <Badge tone={selectedOrg.status === 'ACTIVE' ? 'active' : 'gold'}>
                    {selectedOrg.status}
                  </Badge>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1.25rem', flexWrap: 'wrap' }}>
                <Button
                  size="sm"
                  variant={activeTab === 'members' ? 'primary' : 'outline'}
                  onClick={() => setActiveTab('members')}
                >
                  <Users size={14} /> Members ({members.length})
                </Button>
                {isAdmin && (
                  <>
                    <Button
                      size="sm"
                      variant={activeTab === 'invitations' ? 'primary' : 'outline'}
                      onClick={() => setActiveTab('invitations')}
                    >
                      <MailPlus size={14} /> Invitations ({invitations.length})
                    </Button>
                    <Button
                      size="sm"
                      variant={activeTab === 'settings' ? 'primary' : 'outline'}
                      onClick={() => setActiveTab('settings')}
                    >
                      <Settings size={14} /> Settings
                    </Button>
                  </>
                )}
              </div>

              {activeTab === 'members' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                  {members.map((member) => (
                    <div
                      key={member.userId}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '0.75rem',
                        padding: '0.75rem 1rem',
                        borderRadius: '12px',
                        background: 'var(--color-ice-50)',
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 700, color: 'var(--color-navy-900)' }}>
                          {member.name ?? member.email ?? member.userId}
                        </div>
                        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-500)' }}>
                          {member.email ?? member.userId}
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        {isAdmin ? (
                          <>
                            <select
                              aria-label={`Role for ${member.userId}`}
                              className="sss-select"
                              style={{ width: 'auto', padding: '0.35rem 0.6rem' }}
                              value={member.role}
                              onChange={(e) =>
                                void handleRoleChange(member.userId, e.target.value as OrganizationRole)
                              }
                            >
                              <option value="organisation-administrator">Group Admin</option>
                              <option value="event-organizer">Host</option>
                              <option value="participant">Participant</option>
                            </select>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => void handleRemoveMember(member.userId)}
                              aria-label={`Remove ${member.userId}`}
                            >
                              <Trash2 size={14} />
                            </Button>
                          </>
                        ) : (
                          <Badge tone="navy">{roleLabel(member.role)}</Badge>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {activeTab === 'invitations' && isAdmin && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  <form
                    onSubmit={handleSendInvite}
                    style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'flex-end' }}
                  >
                    <div style={{ flex: 1, minWidth: 220 }}>
                      <InputField
                        id="invite-email"
                        label="Member Email"
                        type="email"
                        placeholder="friend@example.com"
                        value={inviteEmail}
                        onChange={(e) => setInviteEmail(e.target.value)}
                        required
                      />
                    </div>
                    <div style={{ minWidth: 200 }}>
                      <SelectField
                        id="invite-role"
                        label="Role"
                        value={inviteRole}
                        onChange={(e) => setInviteRole(e.target.value as OrganizationRole)}
                      >
                        <option value="participant">Participant</option>
                        <option value="event-organizer">Host</option>
                        <option value="organisation-administrator">Group Admin</option>
                      </SelectField>
                    </div>
                    <Button type="submit" variant="primary">
                      <MailPlus size={15} /> Send Invite
                    </Button>
                  </form>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                    {invitations.map((inv) => (
                      <div
                        key={inv.id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '0.7rem 1rem',
                          borderRadius: '12px',
                          background: 'var(--color-ice-50)',
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 600 }}>{inv.email}</div>
                          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-500)' }}>
                            Role: {roleLabel(inv.role)}
                          </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          <Badge tone={inv.status === 'PENDING' ? 'gold' : 'navy'}>{inv.status}</Badge>
                          {inv.status === 'PENDING' && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => void handleRevokeInvite(inv.id)}
                            >
                              Revoke
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {activeTab === 'settings' && isAdmin && (
                <form onSubmit={handleSaveSettings} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
                  <InputField
                    id="org-edit-name"
                    label="Group Name"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    required
                  />
                  <TextAreaField
                    id="org-edit-desc"
                    label="Description"
                    rows={2}
                    value={editDesc}
                    onChange={(e) => setEditDesc(e.target.value)}
                  />
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontSize: 'var(--text-sm)' }}>
                    <input
                      type="checkbox"
                      checked={allowSelfJoin}
                      onChange={(e) => setAllowSelfJoin(e.target.checked)}
                    />
                    <span>Allow verified company-domain members to self-join</span>
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontSize: 'var(--text-sm)' }}>
                    <input
                      type="checkbox"
                      checked={requireApproval}
                      onChange={(e) => setRequireApproval(e.target.checked)}
                    />
                    <span>Require Group Admin approval before publishing new events</span>
                  </label>
                  <div>
                    <Button type="submit" variant="primary">
                      Save Group Settings
                    </Button>
                  </div>
                </form>
              )}
            </Card>
          )}
        </div>
      )}
    </div>
  );
};
