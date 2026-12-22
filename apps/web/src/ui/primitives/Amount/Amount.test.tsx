import { render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';
import { formatMoneySigned } from '../../format/money-sign.ts';
import { Amount } from './Amount.tsx';

const NBSP = '\u00a0';
const MINUS = '\u2212';

describe('formatMoneySigned', () => {
  it('R-GELD-01: formats cents without a float: zero, large and negative amounts', () => {
    expect(formatMoneySigned(0)).toBe(`0,00${NBSP}€`);
    expect(formatMoneySigned(1)).toBe(`0,01${NBSP}€`);
    expect(formatMoneySigned(123456789012)).toBe(`1.234.567.890,12${NBSP}€`);
    expect(formatMoneySigned(-3031)).toBe(`${MINUS}30,31${NBSP}€`);
  });

  it('shows a plus only for `always` and only above zero', () => {
    expect(formatMoneySigned(3999, 'EUR', 'always')).toBe(`+39,99${NBSP}€`);
    expect(formatMoneySigned(-3999, 'EUR', 'always')).toBe(`${MINUS}39,99${NBSP}€`);
    expect(formatMoneySigned(0, 'EUR', 'always')).toBe(`0,00${NBSP}€`);
    expect(formatMoneySigned(3999, 'EUR', 'auto')).toBe(`39,99${NBSP}€`);
  });

  it('drops the sign for `none`', () => {
    expect(formatMoneySigned(-3999, 'EUR', 'none')).toBe(`39,99${NBSP}€`);
  });

  it('refuses a float', () => {
    expect(() => formatMoneySigned(39.99)).toThrow();
  });
});

describe('Amount', () => {
  it('reads as "minus 30,31 Euro" text: real minus sign, no-break space, euro sign', () => {
    render(<Amount value={-3031} data-testid="a" />);
    expect(screen.getByTestId('a').textContent).toBe(`${MINUS}30,31${NBSP}€`);
  });

  it('is not red for expenses and keeps tabular, nowrap text', () => {
    render(<Amount value={-3031} data-testid="a" />);
    const amount = screen.getByTestId('a');
    expect(amount).toHaveClass('text-default', 'whitespace-nowrap', 'font-semibold');
    expect(amount.className).not.toMatch(/critical/);
  });

  it('draws the movement sign with `sign="always"`', () => {
    render(<Amount value={3999} sign="always" data-testid="a" />);
    expect(screen.getByTestId('a').textContent).toBe(`+39,99${NBSP}€`);
  });

  // The gap between the parts is drawn (flex gap), not typed.
  it('shows the rest "von" the total', () => {
    render(<Amount value={9} of={3999} data-testid="a" />);
    expect(screen.getByTestId('a').textContent).toBe(`0,09${NBSP}€von 39,99${NBSP}€`);
  });

  it('announces a cancelled amount and strikes it through', () => {
    render(<Amount value={12000} variant="void" data-testid="a" />);
    const amount = screen.getByTestId('a');
    expect(amount.textContent).toBe(`storniert: 120,00${NBSP}€`);
    expect(amount).toHaveClass('line-through', 'text-hint');
  });

  it('shows a foreign amount with a named arrow, inline and stacked', () => {
    const original = { value: 1190, currency: 'USD' };
    const { rerender } = render(<Amount value={-1040} original={original} data-testid="a" />);
    expect(screen.getByTestId('a').textContent).toBe(`11,90${NBSP}USD${MINUS}10,40${NBSP}€`);
    expect(screen.getByRole('img', { name: 'umgerechnet' })).toBeInTheDocument();
    rerender(<Amount value={-1040} original={original} variant="stacked" data-testid="a" />);
    expect(screen.getByTestId('a')).toHaveClass('flex-col', 'items-end');
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByTestId('a').textContent).toBe(`${MINUS}10,40${NBSP}€11,90${NBSP}USD`);
  });

  it('has sizes and weights', () => {
    render(
      <>
        <Amount value={100} size="figure" data-testid="f" />
        <Amount value={100} weight="total" data-testid="t" />
        <Amount value={100} weight="regular" data-testid="r" />
      </>,
    );
    expect(screen.getByTestId('f')).toHaveClass('text-figure');
    expect(screen.getByTestId('t')).toHaveClass('font-bold');
    expect(screen.getByTestId('r')).toHaveClass('font-regular');
  });

  it('passes ref, className and native attributes', () => {
    const ref = createRef<HTMLSpanElement>();
    render(<Amount ref={ref} value={100} className="ml-2" data-x="1" data-testid="a" />);
    expect(ref.current).toBe(screen.getByTestId('a'));
    expect(screen.getByTestId('a')).toHaveClass('ml-2');
    expect(screen.getByTestId('a')).toHaveAttribute('data-x', '1');
  });
});
