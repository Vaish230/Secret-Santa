import { CheckCircle2, HelpCircle, PartyPopper, RefreshCw, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../components/ui/Button';
import { Badge, Card } from '../components/ui/Card';
import { SelectField } from '../components/ui/Input';

const PROMPT_SETS: Record<string, string[]> = {
  'Professional & Warm': [
    'Who on the team is most likely to keep their desk spotless all year?',
    'Which teammate always brings the best coffee or snack recommendations?',
    'What was a small win from a colleague that made your week easier this year?',
  ],
  'Light-hearted': [
    'Who is most likely to join a Monday standup with a festive mug already in hand?',
    'If our team hosted a winter bake-off, who would secretly win?',
    'Quick Would You Rather: Hot chocolate at a mountain cabin or an office trivia championship?',
  ],
  Competitive: [
    'Speed Round: Guess your Secret Santa in three clues or fewer!',
    'Who has the fastest streak for guessing colleagues’ wishlist themes?',
    'Team Trivia: Which department submitted wishlists earliest this season?',
  ],
};

export const RevealPartyPage = () => {
  const [environment, setEnvironment] = useState('Corporate / Office');
  const [tone, setTone] = useState<keyof typeof PROMPT_SETS>('Professional & Warm');
  const [generationCount, setGenerationCount] = useState(1);

  const questions = PROMPT_SETS[tone] ?? [];

  return (
    <div className="sss-animate-in">
      <div className="sss-page-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
            <h1 className="sss-page-title">
              <PartyPopper size={27} />
              <span>AI Reveal Party Mode</span>
            </h1>
            <Badge tone="ai">Interactive Host Assistant</Badge>
          </div>
          <p className="sss-page-subtitle">
            Generate workplace-appropriate icebreakers and reveal prompts tailored to your team.
          </p>
        </div>
      </div>

      <div className="sss-grid-2" style={{ alignItems: 'start' }}>
        <Card>
          <h2 style={{ fontSize: 'var(--text-xl)', color: 'var(--color-navy-900)', marginBottom: '1rem' }}>
            Configure Session Prompts
          </h2>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <SelectField
              id="party-env"
              label="Environment"
              value={environment}
              onChange={(e) => setEnvironment(e.target.value)}
            >
              <option value="Corporate / Office">Corporate / Office</option>
              <option value="Engineering & Product">Engineering &amp; Product</option>
              <option value="Cross-Functional All-Hands">Cross-Functional All-Hands</option>
              <option value="University / College">University / College</option>
            </SelectField>

            <SelectField
              id="party-tone"
              label="Group Tone"
              value={tone}
              onChange={(e) => setTone(e.target.value as keyof typeof PROMPT_SETS)}
            >
              <option value="Professional & Warm">Professional &amp; Warm</option>
              <option value="Light-hearted">Light-hearted</option>
              <option value="Competitive">Competitive</option>
            </SelectField>

            <Button
              variant="ai"
              size="lg"
              onClick={() => setGenerationCount((c) => c + 1)}
              style={{ marginTop: '0.4rem' }}
            >
              <Sparkles size={17} />
              <span>Generate Questions</span>
            </Button>
          </div>
        </Card>

        <Card dark>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <HelpCircle size={20} />
              <h2 style={{ fontSize: 'var(--text-lg)', color: '#fff' }}>
                Reveal Party Prompt Board
              </h2>
            </div>
            <Badge tone="gold">
              <RefreshCw size={12} /> Set #{generationCount} · {environment}
            </Badge>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            {questions.map((prompt, idx) => (
              <div
                key={prompt}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '0.75rem',
                  padding: '0.9rem 1rem',
                  borderRadius: '14px',
                  background: 'rgba(255, 255, 255, 0.1)',
                  border: '1px solid rgba(165, 198, 250, 0.22)',
                }}
              >
                <CheckCircle2 size={18} style={{ color: '#fde68a', flexShrink: 0, marginTop: 2 }} />
                <div>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ice-200)', fontWeight: 600 }}>
                    Prompt {idx + 1} · {tone}
                  </div>
                  <div style={{ fontSize: 'var(--text-sm)', color: '#ffffff', marginTop: '0.15rem' }}>
                    {prompt}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
};
