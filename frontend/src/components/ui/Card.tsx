import type { HTMLAttributes, ReactNode } from 'react';

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  interactive?: boolean;
  dark?: boolean;
}

export const Card = ({
  children,
  interactive = false,
  dark = false,
  className,
  ...rest
}: CardProps) => (
  <div
    className={[
      'sss-card',
      interactive ? 'sss-card-interactive' : '',
      dark ? 'sss-card-dark' : '',
      className,
    ]
      .filter(Boolean)
      .join(' ')}
    {...rest}
  >
    {children}
  </div>
);

type BadgeTone = 'active' | 'ai' | 'navy' | 'gold' | 'crimson';

interface BadgeProps {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}

export const Badge = ({ tone = 'navy', children, className }: BadgeProps) => (
  <span className={['sss-badge', `sss-badge-${tone}`, className].filter(Boolean).join(' ')}>
    {children}
  </span>
);
