import { createBrowserRouter } from 'react-router';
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
import { ProfileSettingsPage } from '../pages/ProfileSettingsPage';
import { RevealPartyPage } from '../pages/RevealPartyPage';
import { SecretSantaRevealPage } from '../pages/SecretSantaRevealPage';

export const router = createBrowserRouter([
  {
    element: <AppLayout />,
    errorElement: <RouteError />,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/events/new', element: <CreateJoinEventPage /> },
      { path: '/events', element: <MyEventsPage /> },
      { path: '/events/:eventId', element: <EventDashboardPage /> },
      { path: '/events/:eventId/reveal', element: <SecretSantaRevealPage /> },
      { path: '/reveal', element: <SecretSantaRevealPage /> },
      { path: '/gift-ideas', element: <GiftIdeasPage /> },
      { path: '/reveal-party', element: <RevealPartyPage /> },
      { path: '/leaderboard', element: <LeaderboardPage /> },
      { path: '/profile', element: <ProfileSettingsPage /> },
      { path: '/chat', element: <AnonymousChatPage /> },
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
