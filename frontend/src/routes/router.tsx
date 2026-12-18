import { createBrowserRouter } from 'react-router';
import { lazy, Suspense, type ReactNode } from 'react';
import { RouteError } from '../components/common/RouteError';
import { AppLayout } from '../components/layout/AppLayout';
import { LinkButton } from '../components/ui/Button';
import { EmptyState } from '../components/ui/StateDisplay';
import { AnonymousChatPage } from '../pages/AnonymousChatPage';
import { CreateJoinEventPage } from '../pages/CreateJoinEventPage';
import { EventDashboardPage } from '../pages/EventDashboardPage';
import { GiftIdeasPage } from '../pages/GiftIdeasPage';
import { HomePage } from '../pages/HomePage';
import { LeaderboardPage } from '../pages/LeaderboardPage';
import { MyEventsPage } from '../pages/MyEventsPage';
import { OrganizationsPage } from '../pages/OrganizationsPage';
import { ProfileSettingsPage } from '../pages/ProfileSettingsPage';
import { RevealPartyPage } from '../pages/RevealPartyPage';
import { SecretSantaRevealPage } from '../pages/SecretSantaRevealPage';
import { RequireAuth } from '../components/common/RequireAuth';

const AuthPage = lazy(() => import('../pages/AuthPage').then((module) => ({ default: module.AuthPage })));

const protect = (element: ReactNode) => <RequireAuth>{element}</RequireAuth>;

export const router = createBrowserRouter([
  {
    element: <AppLayout />,
    errorElement: <RouteError />,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/auth', element: <Suspense fallback={<div role="status" className="sss-card">Loading secure sign-in…</div>}><AuthPage /></Suspense> },
      { path: '/events/new', element: protect(<CreateJoinEventPage />) },
      { path: '/organizations', element: protect(<OrganizationsPage />) },
      { path: '/events', element: protect(<MyEventsPage />) },
      { path: '/events/:eventId', element: protect(<EventDashboardPage />) },
      { path: '/events/:eventId/reveal', element: protect(<SecretSantaRevealPage />) },
      { path: '/reveal', element: protect(<SecretSantaRevealPage />) },
      { path: '/gift-ideas', element: protect(<GiftIdeasPage />) },
      { path: '/reveal-party', element: protect(<RevealPartyPage />) },
      { path: '/leaderboard', element: protect(<LeaderboardPage />) },
      { path: '/profile', element: protect(<ProfileSettingsPage />) },
      { path: '/chat', element: protect(<AnonymousChatPage />) },
      {
        path: '*',
        element: (
          <EmptyState
            title="Page not found"
            description="The page you requested does not exist in this Secret Santa workspace."
            action={
              <LinkButton to="/" variant="primary">
                Return Home
              </LinkButton>
            }
          />
        ),
      },
    ],
  },
]);
