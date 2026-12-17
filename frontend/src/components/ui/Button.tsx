import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router';

type ButtonVariant = 'primary' | 'navy' | 'ai' | 'outline' | 'ghost';
type ButtonSize = 'sm' | 'md' | 'lg';

interface BaseProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  children: ReactNode;
  className?: string;
}

const buildClassName = (variant: ButtonVariant, size: ButtonSize, extra?: string) => {
  const sizeClass = size === 'md' ? '' : `sss-btn-${size}`;
  return ['sss-btn', `sss-btn-${variant}`, sizeClass, extra].filter(Boolean).join(' ');
};

export type ButtonProps = BaseProps & ButtonHTMLAttributes<HTMLButtonElement>;

export const Button = ({
  variant = 'navy',
  size = 'md',
  className,
  children,
  type = 'button',
  ...rest
}: ButtonProps) => (
  <button type={type} className={buildClassName(variant, size, className)} {...rest}>
    {children}
  </button>
);

export type LinkButtonProps = BaseProps & LinkProps & AnchorHTMLAttributes<HTMLAnchorElement>;

export const LinkButton = ({
  variant = 'navy',
  size = 'md',
  className,
  children,
  ...rest
}: LinkButtonProps) => (
  <Link className={buildClassName(variant, size, className)} {...rest}>
    {children}
  </Link>
);
