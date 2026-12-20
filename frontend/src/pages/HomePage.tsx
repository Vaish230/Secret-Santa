import {
  ArrowRight,
  Gift,
  Lock,
  MessageSquareLock,
  ShieldCheck,
  Sparkles,
  Target,
} from 'lucide-react';
import { LinkButton } from '../components/ui/Button';
import { Card } from '../components/ui/Card';

const FEATURES = [
  {
    icon: Target,
    tone: 'navy' as const,
    title: 'Secret Santa Events',
    description: 'Create an exchange for your office, friends, or family and set a budget that works for everyone.',
  },
  {
    icon: ShieldCheck,
    tone: 'active' as const,
    title: 'Private Gift Preferences',
    description: 'Share the gift ideas and details that help everyone choose a thoughtful present.',
  },
  {
    icon: Sparkles,
    tone: 'ai' as const,
    title: 'Gift Inspiration',
    description: 'Explore ideas and find a thoughtful surprise for the person you are shopping for.',
  },
  {
    icon: MessageSquareLock,
    tone: 'crimson' as const,
    title: 'Celebrate Together',
    description: 'Keep event details and participants together as everyone gets ready to exchange gifts.',
  },
];

const FAQS = [
  { question: 'How do I start an exchange?', answer: 'Create an event, set its budget and dates, then invite the people taking part.' },
  { question: 'How do participants join?', answer: 'They sign in, open the event invitation link or enter its code, and join the event.' },
  { question: 'Can anyone else see my gift preferences?', answer: 'Your questionnaire answers stay private. After matching, only the preferences you opted to share can be shown to your assigned giver.' },
  { question: 'When can I see my assignment?', answer: 'As soon as the Host generates matching, you can privately view your own recipient. This is separate from Reveal Party.' },
  { question: 'How does anonymous chat work?', answer: 'After matching, chat with your Secret Santa and your recipient using separate anonymous conversations. Names and assignments are not shown in chat.' },
  { question: 'How do personalized gift ideas work?', answer: 'After matching, recommendations use only preferences your recipient chose to share and stay within the event budget.' },
  { question: 'How are Reveal Party clues created?', answer: 'A friendship observation is eligible only when its author consents and the person described separately agrees to be described.' },
];

export const HomePage = () => {
  return (
    <div className="sss-animate-in sss-home-page" style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
      {/* Hero Section */}
      <Card
        dark
        className="sss-home-hero"
        style={{
          padding: '2.5rem',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
            gap: '2rem',
            alignItems: 'center',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', zIndex: 1 }}>
            <div className="sss-hero-title-wrap">
            <h1
              style={{
                fontSize: 'clamp(3.4rem, 6.2vw, 6rem)',
                fontWeight: 800,
                lineHeight: 1.12,
                color: '#ffffff',
              }}
            >
              Christmas<br />Gifts
            </h1>
            </div>

            <p
              style={{
                fontSize: 'var(--text-base)',
                color: 'rgba(231, 240, 255, 0.88)',
                maxWidth: '34rem',
              }}
            >
              Make Christmas more magical with thoughtful surprises, private wishlists, and a Secret
              Santa exchange that brings everyone together.
            </p>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.85rem', marginTop: '0.25rem' }}>
              <LinkButton to="/events/new" variant="primary" size="lg">
                <Gift size={18} />
                <span>Create Event</span>
                <ArrowRight size={17} />
              </LinkButton>
              <LinkButton to="/events/new#join" variant="outline" size="lg">
                <Lock size={17} />
                <span>Join Event</span>
              </LinkButton>
            </div>
          </div>

        </div>
      </Card>

      {/* Feature Cards */}
      <section aria-label="Platform capabilities">
        <div className="sss-grid-4">
          {FEATURES.map((feature) => {
            const Icon = feature.icon;
            return (
              <Card key={feature.title} interactive style={{ padding: '1.35rem' }}>
                <div
                  style={{
                    width: 42,
                    height: 42,
                    borderRadius: '12px',
                    background:
                      feature.tone === 'ai'
                        ? 'var(--color-ai-50)'
                        : feature.tone === 'crimson'
                          ? 'var(--color-crimson-50)'
                          : feature.tone === 'active'
                            ? 'var(--color-pine-50)'
                            : 'var(--color-ice-100)',
                    color:
                      feature.tone === 'ai'
                        ? 'var(--color-ai-600)'
                        : feature.tone === 'crimson'
                          ? 'var(--color-crimson-600)'
                          : feature.tone === 'active'
                            ? 'var(--color-pine-600)'
                            : 'var(--color-navy-800)',
                    display: 'grid',
                    placeItems: 'center',
                    marginBottom: '0.9rem',
                  }}
                >
                  <Icon size={21} />
                </div>
                <h2
                  style={{
                    fontSize: 'var(--text-base)',
                    fontWeight: 700,
                    color: 'var(--color-navy-900)',
                    marginBottom: '0.4rem',
                  }}
                >
                  {feature.title}
                </h2>
                <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-ink-500)' }}>
                  {feature.description}
                </p>
              </Card>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="sss-how-it-works">
        <div className="sss-section-heading">
          <h2 id="sss-how-it-works">How it works</h2>
          <p>Join, get matched privately, prepare a thoughtful gift and celebrate together.</p>
        </div>
        <div className="sss-grid-4">
          {[
            ['1', 'Create or join', 'Set up an event or join with an invitation.'],
            ['2', 'Share preferences', 'Complete gift preferences and kind friendship observations with separate consent.'],
            ['3', 'Get matched privately', 'The Host generates matching. Each participant can immediately see only their own recipient.'],
            ['4', 'Plan and chat', 'Explore consented Gift Ideas and switch between your two anonymous chats.'],
            ['5', 'Submit your gift', 'Upload a gift photo before the Host starts Reveal Party.'],
            ['6', 'Reveal together', 'Guess the giver, enjoy eligible clues and see the results.'],
          ].map(([step, title, description]) => (
            <Card key={step}>
              <div aria-hidden="true" className="sss-step-number">{step}</div>
              <h3>{title}</h3>
              <p>{description}</p>
            </Card>
          ))}
        </div>
      </section>

      <section aria-labelledby="sss-home-faq">
        <div className="sss-section-heading">
          <h2 id="sss-home-faq">Frequently asked questions</h2>
        </div>
        <div style={{ display: 'grid', gap: '.75rem' }}>
          {FAQS.map((item) => (
            <details key={item.question} className="sss-faq-item">
              <summary>{item.question}</summary>
              <p>{item.answer}</p>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
};
