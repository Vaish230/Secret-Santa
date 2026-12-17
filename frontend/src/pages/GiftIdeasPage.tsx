import { BookOpen, Coffee, Cpu, Gift, HeartHandshake, Sparkles, Tag, Wallet } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../components/ui/Button';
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

export const GiftIdeasPage = () => {
  const [selectedCategory, setSelectedCategory] = useState<'All' | GiftSuggestion['category']>('All');
  const [selectedBudget, setSelectedBudget] = useState<'all' | GiftSuggestion['budgetTier']>('all');
  const [selectedGift, setSelectedGift] = useState<GiftSuggestion | null>(null);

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
              <span>AI Gift Ideas</span>
            </h1>
            <Badge tone="ai">AI-Curated</Badge>
          </div>
          <p className="sss-page-subtitle">
            Tailored recommendations for Sneha Kulkarni based on wishlist preferences and company
            budget guidelines.
          </p>
        </div>

        <Button variant="ai" onClick={() => setSelectedBudget('all')}>
          <Sparkles size={16} />
          <span>Get More Ideas</span>
        </Button>
      </div>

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
                    <Badge tone="ai">{gift.matchScore}% Match</Badge>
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
