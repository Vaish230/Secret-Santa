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
  { question: 'How does matching work?', answer: 'The Host generates a one-to-one draw for joined participants. Saved restrictions are respected, and each participant can see only their own assignment.' },
  { question: 'When can I see my assignment?', answer: 'As soon as matching succeeds, open your private assignment to see your recipient. The assignment is visible only to you and remains separate from Reveal Party.' },
  { question: 'Can anyone else see my gift preferences?', answer: 'Your answers stay private. After matching, your assigned giver can receive only the preference details you chose to share.' },
  { question: 'How does Anonymous Gift Chat work?', answer: 'After matching, you can switch between two separate anonymous conversations: the person gifting to you and the person you are gifting to. The chat labels do not show identities.' },
  { question: 'How do personalized Gift Ideas work?', answer: 'After matching, personalized recommendations are available only when your recipient opted to share gift preferences. Recommendations follow the event currency and budget.' },
  { question: 'How are friendship clues included?', answer: 'A submitted observation is considered only when its author agrees to use it as a clue and the person described separately agrees to be described. Sensitive, identifying, conflicting or unclear answers are left out.' },
  { question: 'When can I submit a gift photo?', answer: 'After matching, submit a gift photo before the Host starts Reveal Party. Submissions lock when the party begins.' },
  { question: 'What happens during Reveal Party?', answer: 'The Host starts the party and opens gifts one at a time. Each gift has three clue stages: a 5-second clue reveal followed by a 15-second guessing window. Earlier clues stay visible.' },
  { question: 'How does Reveal Party scoring work?', answer: 'A correct guess earns 5 points in the first stage, 3 in the second or 1 in the third. Each person can score only once per gift; the Host reveals the giver after the round closes.' },
];

const ROADMAP = [
  { title: 'Create or join an event', detail: 'The Host creates the exchange; everyone else joins with its invitation.', who: 'Host + participants', unlock: 'Start here' },
  { title: 'Share gift preferences', detail: 'Participants save gift preferences. Each person controls what may be shared with their giver.', who: 'Participant', unlock: 'Before matching · optional answers' },
  { title: 'Add friendship observations', detail: 'Share kind memories or habits and choose whether each response may become a clue. The person described gives separate consent.', who: 'Participant · optional', unlock: 'Before Reveal Party' },
  { title: 'Generate matching', detail: 'The Host creates the one-to-one draw with the event restrictions.', who: 'Host', unlock: 'After participants join' },
  { title: 'Privately discover your recipient', detail: 'Each participant can open only their own assignment as soon as matching succeeds.', who: 'Participant', unlock: 'Immediately after matching' },
  { title: 'Plan, get ideas and chat', detail: 'Use separate anonymous chats with your Secret Santa and recipient. Personalized Gift Ideas need the recipient’s sharing consent and stay within budget.', who: 'Participant', unlock: 'After matching' },
  { title: 'Submit a gift photo', detail: 'Upload the gift for its recipient before the party starts. The image appears in that gift’s round.', who: 'Participant', unlock: 'After matching · before Reveal Party' },
  { title: 'Play Reveal Party', detail: 'The Host starts the party. Reveal three clues over timed stages, make guesses, earn 5/3/1 points, then see the giver revealed.', who: 'Host starts · everyone plays', unlock: 'When the Host launches it' },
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
        <ol className="sss-home-roadmap" aria-label="Secret Santa event roadmap">
          {ROADMAP.map((step, index) => <li key={step.title}>
            <div className="sss-roadmap-stop" aria-hidden="true">{index + 1}</div>
            <Card className="sss-roadmap-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '.6rem', alignItems: 'baseline', flexWrap: 'wrap' }}>
                <h3 style={{ margin: 0 }}>{step.title}</h3><span className="sss-roadmap-who">{step.who}</span>
              </div>
              <p>{step.detail}</p>
              <small>{step.unlock}</small>
            </Card>
          </li>)}
        </ol>
        <style>{`.sss-home-roadmap{position:relative;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1rem 2rem;list-style:none;padding:0;margin:1.5rem 0}.sss-home-roadmap:before{content:"";position:absolute;left:50%;top:1rem;bottom:1rem;width:3px;border-radius:3px;background:linear-gradient(var(--color-pine-600),var(--color-crimson-600));transform:translateX(-50%)}.sss-home-roadmap li{position:relative;display:flex;align-items:stretch;min-width:0}.sss-home-roadmap li:nth-child(odd){padding-right:2rem}.sss-home-roadmap li:nth-child(even){padding-left:2rem;margin-top:2.2rem}.sss-roadmap-stop{position:absolute;z-index:1;left:50%;top:1rem;width:2rem;height:2rem;display:grid;place-items:center;border-radius:50%;border:3px solid #fff;background:var(--color-pine-600);color:#fff;font-weight:800;box-shadow:0 0 0 3px var(--color-ice-200);transform:translateX(-50%)}.sss-roadmap-card{width:100%;padding:1.2rem}.sss-roadmap-card p{margin:.65rem 0;color:var(--color-ink-600)}.sss-roadmap-card small{color:var(--color-pine-700);font-weight:700}.sss-roadmap-who{font-size:var(--text-xs);color:var(--color-crimson-700);font-weight:700}@media(max-width:680px){.sss-home-roadmap{grid-template-columns:1fr;gap:.75rem;padding-left:1rem}.sss-home-roadmap:before{left:1rem}.sss-home-roadmap li:nth-child(odd),.sss-home-roadmap li:nth-child(even){padding:0 0 0 2.25rem;margin:0}.sss-roadmap-stop{left:1rem;top:1.25rem}.sss-roadmap-card{padding:1rem}}@media(prefers-reduced-motion:reduce){.sss-home-roadmap *{scroll-behavior:auto!important;transition:none!important}}`}</style>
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
