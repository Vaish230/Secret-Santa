import type { UserProfile } from '@sss/shared';
import { Bell, Gift, Lock, Settings, Sliders, User } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { apiGet, apiPatch } from '../api/client';
import { Button } from '../components/ui/Button';
import { Badge, Card } from '../components/ui/Card';
import { InputField, TextAreaField } from '../components/ui/Input';
import { EMPTY_PROFILE_FORM, hasSavedProfileDetails, loadProfile, type ProfileFormValues } from './profile-data';

type ProfileSection = 'profile' | 'wishlist' | 'preferences' | 'security' | 'notifications';

const SECTIONS: { id: ProfileSection; label: string; icon: typeof User }[] = [
  { id: 'profile', label: 'My Profile', icon: User },
  { id: 'wishlist', label: 'Wishlist', icon: Gift },
  { id: 'preferences', label: 'Account Settings', icon: Sliders },
  { id: 'security', label: 'Security', icon: Lock },
  { id: 'notifications', label: 'Notifications', icon: Bell },
];

export const ProfileSettingsPage = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [section, setSection] = useState<ProfileSection>('profile');
  const [profile, setProfile] = useState<ProfileFormValues>(EMPTY_PROFILE_FORM);
  const [loadStatus, setLoadStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);

  const refreshProfile = useCallback(async () => {
    setLoadStatus('loading');
    setLoadError(null);
    const result = await loadProfile(() => apiGet<UserProfile>('/me/profile'));
    if (result.status === 'error') {
      setLoadStatus('error');
      setLoadError(result.message);
      return;
    }
    setProfile(result.values);
    setLoadStatus('ready');
  }, []);

  useEffect(() => { void refreshProfile(); }, [refreshProfile]);

  useEffect(() => {
    const requestedSection = searchParams.get('section');
    if (requestedSection && SECTIONS.some((item) => item.id === requestedSection)) {
      setSection(requestedSection as ProfileSection);
    }
  }, [searchParams]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSavedNotice(null);
    setErrorNotice(null);
    try {
      const updated = await apiPatch<UserProfile>('/me/profile', {
        name: profile.fullName.trim(),
        department: profile.department.trim(),
        jobTitle: profile.jobTitle.trim(),
        wishlist: profile.wishlist.trim(),
        notificationsEnabled: profile.notificationsEnabled,
      });
      setProfile({ ...profile, fullName: updated.name ?? profile.fullName, email: updated.email ?? profile.email });
      setSavedNotice('Profile saved');
      setTimeout(() => setSavedNotice(null), 2500);
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Unable to save profile.');
    }
  };

  return (
    <div className="sss-animate-in">
      <div className="sss-page-header">
        <div>
          <h1 className="sss-page-title">
            <Settings size={27} />
            <span>Profile &amp; Settings</span>
          </h1>
          <p className="sss-page-subtitle">
            Manage your profile, gift wishlist, privacy preferences, and alerts.
          </p>
        </div>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(220px, 260px) 1fr',
          gap: '1.5rem',
          alignItems: 'start',
        }}
        className="sss-profile-grid"
      >
        <Card>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.9rem', marginBottom: '1.25rem', paddingBottom: '1rem', borderBottom: '1px solid var(--border-subtle)' }}>
            <div
              style={{
                width: 48,
                height: 48,
                borderRadius: '50%',
                background: 'var(--bg-navy-gradient)',
                color: '#fff',
                display: 'grid',
                placeItems: 'center',
                fontWeight: 800,
              }}
            >
              {profile.fullName
                .split(' ')
                .map((p) => p[0])
                .join('')
                .slice(0, 2)
                .toUpperCase() || 'U'}
            </div>
            <div>
              <div style={{ fontWeight: 700, color: 'var(--color-navy-900)' }}>{profile.fullName || 'Your profile'}</div>
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-500)' }}>{profile.email}</div>
            </div>
          </div>

          <nav aria-label="Profile sections" style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
            {SECTIONS.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSection(item.id);
                    setSearchParams({ section: item.id });
                  }}
                  className={`sss-btn ${active ? 'sss-btn-navy' : 'sss-btn-ghost'}`}
                  style={{ justifyContent: 'flex-start', borderRadius: '12px' }}
                >
                  <Icon size={16} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </Card>

        <Card>
          <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
              <h2 style={{ fontSize: 'var(--text-xl)', color: 'var(--color-navy-900)', textTransform: 'capitalize' }}>
                {section === 'profile' ? 'My Profile' : section === 'preferences' ? 'Account Settings' : section}
              </h2>
              {savedNotice && <Badge tone="active">{savedNotice}</Badge>}
              {errorNotice && <Badge tone="crimson">{errorNotice}</Badge>}
            </div>

            {loadStatus === 'loading' && <p role="status">Loading your profile…</p>}
            {loadStatus === 'error' && (
              <div role="alert" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '0.75rem' }}>
                <p>{loadError}</p>
                <Button type="button" variant="outline" onClick={() => void refreshProfile()}>Retry loading profile</Button>
              </div>
            )}

            {loadStatus === 'ready' && !hasSavedProfileDetails(profile) && (
              <p role="status">Your profile is empty. Add your details below to get started.</p>
            )}

            {loadStatus === 'ready' && section === 'profile' && (
              <>
                <InputField
                  id="profile-name"
                  label="Full Name"
                  value={profile.fullName}
                  onChange={(e) => setProfile({ ...profile, fullName: e.target.value })}
                />
                <InputField
                  id="profile-email"
                  label="Email Address"
                  type="email"
                  value={profile.email}
                  disabled
                />
                <InputField
                  id="profile-dept"
                  label="Department / Team"
                  value={profile.department}
                  onChange={(e) => setProfile({ ...profile, department: e.target.value })}
                />
                <InputField
                  id="profile-title"
                  label="Job Title"
                  value={profile.jobTitle}
                  onChange={(e) => setProfile({ ...profile, jobTitle: e.target.value })}
                />
              </>
            )}

            {loadStatus === 'ready' && section === 'wishlist' && (
              <TextAreaField
                id="profile-wishlist"
                label="Gift Wishlist & Interests"
                rows={4}
                hint="Visible anonymously only to your assigned Secret Santa."
                value={profile.wishlist}
                onChange={(e) => setProfile({ ...profile, wishlist: e.target.value })}
              />
            )}

            {loadStatus === 'ready' && (section === 'preferences' || section === 'security' || section === 'notifications') && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', padding: '0.5rem 0' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', fontSize: 'var(--text-sm)' }}>
                  <input
                    type="checkbox"
                    checked={profile.notificationsEnabled}
                    onChange={(e) => setProfile({ ...profile, notificationsEnabled: e.target.checked })}
                  />
                  <span>Receive email notifications for draw assignments and anonymous messages</span>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', fontSize: 'var(--text-sm)' }}>
                  <input type="checkbox" defaultChecked />
                  <span>Keep my department visible for intelligent conflict-free matching</span>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', fontSize: 'var(--text-sm)' }}>
                  <input type="checkbox" defaultChecked />
                  <span>Mask sender identity in all gift-coordination messages</span>
                </label>
              </div>
            )}

            {loadStatus === 'ready' && <div style={{ marginTop: '0.5rem' }}>
              <Button type="submit" variant="primary" size="lg">Update Profile</Button>
            </div>}
          </form>
        </Card>
      </div>

      <style>{`
        @media (max-width: 820px) {
          .sss-profile-grid {
            grid-template-columns: 1fr !important;
          }
        }
      `}</style>
    </div>
  );
};
