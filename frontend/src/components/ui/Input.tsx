import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';

interface FieldWrapperProps {
  label: string;
  htmlFor: string;
  hint?: string;
  children: ReactNode;
}

const FieldWrapper = ({ label, htmlFor, hint, children }: FieldWrapperProps) => (
  <div className="sss-field">
    <label className="sss-label" htmlFor={htmlFor}>
      {label}
    </label>
    {children}
    {hint && (
      <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-500)' }}>{hint}</span>
    )}
  </div>
);

interface InputFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  id: string;
  hint?: string;
}

export const InputField = ({ label, id, hint, className, ...rest }: InputFieldProps) => (
  <FieldWrapper label={label} htmlFor={id} hint={hint}>
    <input id={id} className={['sss-input', className].filter(Boolean).join(' ')} {...rest} />
  </FieldWrapper>
);

interface SelectFieldProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  id: string;
  hint?: string;
  children: ReactNode;
}

export const SelectField = ({ label, id, hint, className, children, ...rest }: SelectFieldProps) => (
  <FieldWrapper label={label} htmlFor={id} hint={hint}>
    <select id={id} className={['sss-select', className].filter(Boolean).join(' ')} {...rest}>
      {children}
    </select>
  </FieldWrapper>
);

interface TextAreaFieldProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string;
  id: string;
  hint?: string;
}

export const TextAreaField = ({ label, id, hint, className, ...rest }: TextAreaFieldProps) => (
  <FieldWrapper label={label} htmlFor={id} hint={hint}>
    <textarea
      id={id}
      className={['sss-textarea', className].filter(Boolean).join(' ')}
      {...rest}
    />
  </FieldWrapper>
);
