import { Bell, Gift, Lock, Settings, Sliders, User } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import type { CurrentUser } from '@sss/shared';
import { apiGet } from '../api/client';
import { Button } from '../components/ui/Button';
import { Badge, Card } from '../components/ui/Card';
import { InputField, TextAreaField } from '../components/ui/Input';

type ProfileSection = 'profile' | 'wishlist' | 'preferences' | 'security' | 'notifications';

const SECTIONS: { id: ProfileSection; label: string; icon: typeof User }[] = [
  { id: 'profile', label: 'My Profile', icon: User },
  { id: 'wishlist', label: 'Wishlist', icon: Gift },
  { id: 'preferences', label: 'Preferences', icon: Sliders },
  { id: 'security', label: 'Security', icon: Lock },
  { id: 'notifications', label: 'Notifications', icon: Bell },
];

export const ProfileSettingsPage = () => {
  const [section, setSection] = useState<ProfileSection>('profile');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [profileError, setProfileError] = useState('');
  const [department, setDepartment] = useState('Platform Engineering');
  const [wishlist, setWishlist] = useState(
    'Mechanical keyboard keycaps, specialty pour-over coffee, hardcover engineering books',
  );
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    apiGet<CurrentUser>('/me')
      .then((profile) => {
        setFullName(profile.name ?? '');
        setEmail(profile.email ?? '');
        setProfileError('');
      })
      .catch((error: unknown) => setProfileError(error instanceof Error ? error.message : 'Could not load your account profile.'));
  }, []);

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2500);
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
            Manage your organizational profile, gift wishlist, privacy preferences, and alerts.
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
              SD
            </div>
            <div>
              <div style={{ fontWeight: 700, color: 'var(--color-navy-900)' }}>{fullName || 'Account profile'}</div>
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-500)' }}>{email}</div>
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
                  onClick={() => setSection(item.id)}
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
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h2 style={{ fontSize: 'var(--text-xl)', color: 'var(--color-navy-900)', textTransform: 'capitalize' }}>
                {section === 'profile' ? 'My Profile' : section}
              </h2>
              {savedNotice && <Badge tone="active">Changes saved</Badge>}
            </div>

            {profileError && section === 'profile' && <p className="sss-auth-error" role="alert">{profileError}</p>}

            {section === 'profile' && (
              <>
                <InputField
                  id="profile-name"
                  label="Full Name"
                  value={fullName}
                  readOnly
                />
                <InputField
                  id="profile-email"
                  label="Work Email"
                  type="email"
                  value={email}
                  readOnly
                />
                <InputField
                  id="profile-dept"
                  label="Department / Team"
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                />
              </>
            )}

            {section === 'wishlist' && (
              <TextAreaField
                id="profile-wishlist"
                label="Gift Wishlist & Interests"
                rows={4}
                hint="Visible anonymously only to your assigned Secret Santa."
                value={wishlist}
                onChange={(e) => setWishlist(e.target.value)}
              />
            )}

            {(section === 'preferences' || section === 'security' || section === 'notifications') && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', padding: '0.5rem 0' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', fontSize: 'var(--text-sm)' }}>
                  <input type="checkbox" defaultChecked />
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

            {section !== 'profile' && <div style={{ marginTop: '0.5rem' }}>
              <Button type="submit" variant="primary" size="lg">Save Preferences</Button>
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
