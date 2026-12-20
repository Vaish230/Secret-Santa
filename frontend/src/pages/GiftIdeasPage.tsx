import { BookOpen, Coffee, Cpu, Gift, HeartHandshake, Sparkles, Tag, Wallet } from 'lucide-react';
import { useCallback, useState } from 'react';
import type { EventSummary } from '@sss/shared';
import { apiGet } from '../api/client';
import { eventApiPath } from './event-route';
import { Button, LinkButton } from '../components/ui/Button';
import { Badge, Card } from '../components/ui/Card';
import { EmptyState } from '../components/ui/StateDisplay';
import { GIFT_SUGGESTIONS, type GiftSuggestion } from '../data/mockWorkspace';

const CATEGORIES: Array<'All' | GiftSuggestion['category']> = [
  'All',
  'Tech & Desk',
  'Books',
  'Wellness & Care',
  'Accessories',
  'Gourmet',
];

const BUDGETS: Array<{ id: 'all' | GiftSuggestion['budgetTier']; label: string }> = [
  { id: 'all', label: 'All Budgets' },
  { id: '500-1000', label: '₹500 – ₹1,000' },
  { id: '1000-2500', label: '₹1,000 – ₹2,500' },
];

const categoryIcon = (category: GiftSuggestion['category']) => {
  switch (category) {
    case 'Tech & Desk':
      return Cpu;
    case 'Books':
      return BookOpen;
    case 'Wellness & Care':
      return HeartHandshake;
    case 'Gourmet':
      return Coffee;
    default:
      return Gift;
  }
};

interface Recommendation { title: string; idea: string; estimatedPrice: number }
interface RecommendationResponse { status: string; currency?: string; minBudget?: number; maxBudget?: number; recommendations: Recommendation[] }

export const GiftIdeasPage = ({ event }: { event?: EventSummary }) => {
  const [selectedCategory, setSelectedCategory] = useState<'All' | GiftSuggestion['category']>('All');
  const [selectedBudget, setSelectedBudget] = useState<'all' | GiftSuggestion['budgetTier']>('all');
  const [selectedGift, setSelectedGift] = useState<GiftSuggestion | null>(null);
  const [recommendations, setRecommendations] = useState<RecommendationResponse | null>(null);
  const [recommendationsLoading, setRecommendationsLoading] = useState(false);
  const [recommendationsError, setRecommendationsError] = useState<string | null>(null);

  const loadRecommendations = useCallback(async () => {
    if (!event) return;
    setRecommendationsLoading(true);
    setRecommendationsError(null);
    try {
      setRecommendations(await apiGet<RecommendationResponse>(eventApiPath(event, '/gift-recommendations')));
    } catch (cause) {
      setRecommendationsError(cause instanceof Error ? cause.message : 'Personalized ideas could not be loaded.');
    } finally { setRecommendationsLoading(false); }
  }, [event?.id, event?.orgId]);

  const filtered = GIFT_SUGGESTIONS.filter((item) => {
    const matchesCat = selectedCategory === 'All' || item.category === selectedCategory;
    const matchesBudget = selectedBudget === 'all' || item.budgetTier === selectedBudget;
    return matchesCat && matchesBudget;
  });

  return (
    <div className="sss-animate-in">
      <div className="sss-page-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
            <h1 className="sss-page-title">
              <Sparkles size={27} />
              <span>Gift Ideas</span>
            </h1>
            <Badge tone="navy">Sample ideas</Badge>
          </div>
          <p className="sss-page-subtitle">
            Browse sample suggestions by category and budget. Personalized recommendations will be event-specific and respect the event budget and your recipient’s sharing consent.
          </p>
        </div>

        {event ? <Button variant="ai" disabled={recommendationsLoading || !event.hasAssignments || !['revealed', 'completed'].includes(String(event.revealState))} onClick={() => void loadRecommendations()}>
          <Sparkles size={16} /><span>{recommendationsLoading ? 'Finding ideas…' : 'Get personalized ideas'}</span>
        </Button> : <Button variant="outline" onClick={() => setSelectedBudget('all')}><Sparkles size={16} /><span>Show all sample ideas</span></Button>}
      </div>

      {!event && <Card style={{ marginBottom: '1.5rem' }}>
        <p style={{ margin: 0 }}>To get recommendations for an assigned recipient, open an event and choose its Gift Ideas tab after the assignment reveal.</p>
        <LinkButton to="/events" variant="primary" size="sm" style={{ marginTop: '.75rem' }}>Open My Events</LinkButton>
      </Card>}
      {event && <Card aria-live="polite" style={{ marginBottom: '1.5rem' }}>
        <h2 style={{ color: 'var(--color-navy-900)', marginTop: 0 }}>Ideas for your assigned recipient</h2>
        {!event.hasAssignments || !['revealed', 'completed'].includes(String(event.revealState))
          ? <p style={{ marginBottom: 0 }}>Personalized recommendations open after matching and the assignment reveal.</p>
          : <p style={{ marginBottom: 0 }}>Recommendations use only the recipient preferences they chose to share and this event’s budget ({event.currency ?? 'INR'} {event.minBudget}–{event.maxBudget}).</p>}
        {recommendationsError && <p role="alert" style={{ color: 'var(--color-danger-700, #9b1c1c)' }}>{recommendationsError}</p>}
        {recommendations?.status && recommendations.status !== 'SHARED' && <p role="status">The recipient has not shared a completed gift profile, so personalized recommendations are unavailable.</p>}
        {recommendations?.recommendations.map((idea) => <div key={idea.title} style={{ padding: '.75rem 0', borderTop: '1px solid var(--border-subtle)' }}>
          <strong>{idea.title}</strong><p style={{ margin: '.25rem 0', color: 'var(--color-ink-700)' }}>{idea.idea}</p>
          <span style={{ color: 'var(--color-ink-500)', fontSize: 'var(--text-sm)' }}>Estimated {recommendations.currency ?? event.currency ?? 'INR'} {idea.estimatedPrice}</span>
        </div>)}
      </Card>}

      {/* Filters */}
      <Card style={{ marginBottom: '1.5rem', padding: '1.1rem 1.35rem' }}>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '1rem',
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`sss-btn sss-btn-sm ${
                  selectedCategory === cat ? 'sss-btn-navy' : 'sss-btn-outline'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <Wallet size={16} style={{ color: 'var(--color-navy-800)' }} />
            {BUDGETS.map((tier) => (
              <button
                key={tier.id}
                type="button"
                onClick={() => setSelectedBudget(tier.id)}
                className={`sss-btn sss-btn-sm ${
                  selectedBudget === tier.id ? 'sss-btn-ai' : 'sss-btn-outline'
                }`}
              >
                {tier.label}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {selectedGift && (
        <Card
          style={{
            marginBottom: '1.5rem',
            borderColor: 'rgba(109, 40, 217, 0.3)',
            background: 'var(--color-ai-50)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
            <div>
              <Badge tone="ai">{selectedGift.matchScore}% Match</Badge>
              <h2 style={{ fontSize: 'var(--text-lg)', marginTop: '0.4rem', color: 'var(--color-navy-900)' }}>
                {selectedGift.title} — ₹{selectedGift.price}
              </h2>
              <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-ink-700)', marginTop: '0.25rem' }}>
                {selectedGift.matchReason}
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={() => setSelectedGift(null)}>
              Dismiss
            </Button>
          </div>
        </Card>
      )}

      {filtered.length === 0 ? (
        <EmptyState
          title="No gift ideas match these filters"
          description="Try resetting the budget or category filter to view all curated suggestions."
          action={
            <Button
              variant="navy"
              onClick={() => {
                setSelectedCategory('All');
                setSelectedBudget('all');
              }}
            >
              Reset Filters
            </Button>
          }
        />
      ) : (
        <div className="sss-grid-3">
          {filtered.map((gift) => {
            const Icon = categoryIcon(gift.category);
            return (
              <Card key={gift.id} interactive style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
                <div
                  style={{
                    height: 120,
                    borderRadius: '14px',
                    background: 'linear-gradient(135deg, #e7f0ff 0%, #f5f3ff 100%)',
                    display: 'grid',
                    placeItems: 'center',
                    position: 'relative',
                  }}
                >
                  <Icon size={40} style={{ color: 'var(--color-navy-800)' }} />
                  <span
                    style={{
                      position: 'absolute',
                      top: 10,
                      right: 10,
                    }}
                  >
                    <Badge tone="navy">Sample idea</Badge>
                  </span>
                </div>

                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: 'var(--text-xs)', color: 'var(--color-ink-500)', marginBottom: '0.25rem' }}>
                    <Tag size={12} />
                    <span>{gift.category}</span>
                  </div>
                  <h2 style={{ fontSize: 'var(--text-base)', fontWeight: 700, color: 'var(--color-navy-900)' }}>
                    {gift.title}
                  </h2>
                  <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-500)', marginTop: '0.35rem' }}>
                    {gift.matchReason}
                  </p>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: '0.5rem', borderTop: '1px solid var(--border-subtle)' }}>
                  <span style={{ fontWeight: 800, fontSize: 'var(--text-lg)', color: 'var(--color-navy-900)' }}>
                    ₹{gift.price}
                  </span>
                  <Button variant="primary" size="sm" onClick={() => setSelectedGift(gift)}>
                    View Details
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
};
