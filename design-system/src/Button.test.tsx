import { render, screen, fireEvent } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Button } from './Button';
describe('AO-020 G3 — native button semantics', () => {
  it('Given a form, when the default button is activated, then it does not submit', () => {
    const submit = vi.fn((event: React.SubmitEvent) => { event.preventDefault(); });
    const click = vi.fn();
    render(<form onSubmit={submit}><Button onClick={click}>Ação local</Button></form>);
    const button = screen.getByRole('button', { name: 'Ação local' });
    fireEvent.click(button);
    expect(click).toHaveBeenCalledOnce();
    expect(submit).not.toHaveBeenCalled();
    expect(button).toHaveAttribute('type', 'button');
  });
  it('Given explicit submission, when activated, then native submission is retained', () => {
    const submit = vi.fn((event: React.SubmitEvent) => { event.preventDefault(); });
    const ref = createRef<HTMLButtonElement>();
    render(<form onSubmit={submit}><Button ref={ref} type="submit">Enviar</Button></form>);
    expect(ref.current).toBe(screen.getByRole('button', { name: 'Enviar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    expect(submit).toHaveBeenCalledOnce();
  });
  it('Given disabled, when clicked, then neither action nor submission runs', () => {
    const click = vi.fn();
    render(<Button disabled onClick={click}>Desativado</Button>);
    const button = screen.getByRole('button', { name: 'Desativado' });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(click).not.toHaveBeenCalled();
  });
});
