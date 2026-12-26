import { StrictMode } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { ConnectionMonitor } from './ConnectionMonitor';
import { readHealth, type HealthReader } from './health-reader';

const PRIVATE = 'https://user:synthetic-secret@private.example.test/health';

interface Read {
  readonly signal: AbortSignal;
  readonly resolve: (value: unknown) => void;
}

/** Fake port. Answers are `unknown` on purpose: types do not hold for a faulty adapter at run time. */
function fakeReader(answer?: () => unknown) {
  const reads: Read[] = [];
  const read = (...args: readonly unknown[]) => {
    expect(args).toEqual([expect.any(AbortSignal)]);
    if (answer) {
      reads.push({ signal: args[0] as AbortSignal, resolve: () => undefined });
      return answer();
    }
    return new Promise((resolve) => { reads.push({ signal: args[0] as AbortSignal, resolve }); });
  };
  return { reader: { read } as HealthReader, reads };
}

function at(reads: readonly Read[], index: number): Read {
  const read = reads.at(index);
  if (!read) throw new Error(`expected read ${String(index)}`);
  return read;
}

const label = () => document.querySelector('.connection__label')?.textContent;
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const retry = () => { fireEvent.click(screen.getByRole('button', { name: 'Tentar verificar API novamente' })); };

let consoleSpies: MockInstance[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  consoleSpies = (['debug', 'error', 'info', 'log', 'warn'] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => undefined));
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('the feature must not reach the network'); }));
});

afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  for (const spy of consoleSpies) expect(spy).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});

const malformed: readonly (readonly [string, unknown])[] = [
  ['null', null],
  ['undefined', undefined],
  ['a string', 'available'],
  ['a list', ['available']],
  ['an empty object', {}],
  ['an unknown status', { status: 'ready' }],
  ['a status of the screen, not of the port', { status: 'online' }],
  ['an inherited property name', { status: 'constructor' }],
  ['a non-text status', { status: 200 }],
  ['a raw error', new Error(PRIVATE)],
];

const breaches: readonly (readonly [string, () => unknown])[] = [
  ...malformed.map(([name, value]) => [`resolves ${name}`, () => Promise.resolve(value)] as const),
  ['answers without a promise', () => null],
  ['throws', () => { throw new Error(PRIVATE); }],
  ['rejects', () => Promise.reject(new Error(PRIVATE))],
  ['throws while its outcome is inspected', () => Promise.resolve({ get status(): string { throw new Error(PRIVATE); } })],
];

const refuse = (): never => { throw new Error(PRIVATE); };

/** Each one reads as `available` through plain property access, yet is not a plain record that owns that value. */
const disguised: readonly (readonly [string, () => unknown])[] = [
  ['a list with a status', () => Object.assign([], { status: 'available' })],
  ['a list posing as a plain record', () => Object.setPrototypeOf(Object.assign([], { status: 'available' }), null) as unknown],
  ['an inherited status', () => Object.create({ status: 'available' }) as unknown],
  ['a class instance', () => new (class { readonly status = 'available'; })()],
  ['a proxy that refuses its prototype', () => new Proxy({ status: 'available' }, { getPrototypeOf: refuse })],
  ['a proxy that refuses its descriptors', () => new Proxy({ status: 'available' }, { getOwnPropertyDescriptor: refuse })],
];

describe('health reading port', () => {
  it('rebuilds a valid outcome with only its status', async () => {
    const { reader } = fakeReader(() => Promise.resolve({ status: 'available', url: PRIVATE }));
    await expect(readHealth(reader, new AbortController().signal)).resolves.toStrictEqual({ status: 'available' });
  });
});

describe('connection monitor with an injected port', () => {
  it('stays local and starts nothing without a reader', async () => {
    render(<ConnectionMonitor reader={null} />);
    await advance(6000);
    expect(label()).toBe('Modo local');
    expect(screen.queryByRole('button')).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ['available', 'API respondeu'],
    ['configuration', 'URL de API inválida'],
    ['response', 'Resposta inválida'],
    ['unavailable', 'API indisponível'],
  ])('shows only the status of a valid %s outcome', async (status, text) => {
    const { reader, reads } = fakeReader(() => Promise.resolve({ status, url: PRIVATE, cause: new Error(PRIVATE) }));
    render(<ConnectionMonitor reader={reader} />);
    expect(label()).toBe('Verificando API');
    await advance(0);
    expect(label()).toBe(text);
    expect(document.body.innerHTML).not.toContain('synthetic-secret');
    await advance(6000);
    expect(label()).toBe(text);
    expect(reads).toHaveLength(1);
  });

  it.each(breaches)('turns a reader that %s into a generic unavailable', async (_, answer) => {
    const { reader, reads } = fakeReader(answer);
    render(<ConnectionMonitor reader={reader} />);
    await advance(0);
    expect(label()).toBe('API indisponível');
    expect(document.body.innerHTML).not.toContain('synthetic-secret');
    expect(vi.getTimerCount()).toBe(0);
    retry();
    expect(label()).toBe('Verificando API');
    await advance(0);
    expect(label()).toBe('API indisponível');
    expect(reads).toHaveLength(2);
  });

  it.each(disguised)('refuses %s as unavailable, and recovers on retry', async (_, build) => {
    let value: unknown = build();
    const { reader, reads } = fakeReader(() => Promise.resolve(value));
    render(<ConnectionMonitor reader={reader} />);
    await advance(0);
    expect(label()).toBe('API indisponível');
    expect(document.body.innerHTML).not.toContain('synthetic-secret');
    expect(vi.getTimerCount()).toBe(0);
    value = { status: 'available' };
    retry();
    await advance(0);
    expect(label()).toBe('API respondeu');
    expect(reads).toHaveLength(2);
  });

  it('refuses a status getter without running it', async () => {
    const getter = vi.fn(() => 'available');
    const { reader } = fakeReader(() => Promise.resolve(Object.defineProperty({}, 'status', { get: getter, enumerable: true })));
    render(<ConnectionMonitor reader={reader} />);
    await advance(0);
    expect(getter).toHaveBeenCalledTimes(0);
    expect(label()).toBe('API indisponível');
  });

  it.each([
    ['a plain record', Object.prototype],
    ['a record without prototype', null],
  ])('accepts %s and never reads its extra fields', async (_, prototype) => {
    const extra = vi.fn(() => PRIVATE);
    const value: unknown = Object.create(prototype, {
      status: { value: 'available', enumerable: true },
      detail: { get: extra, enumerable: true },
    });
    const { reader } = fakeReader(() => Promise.resolve(value));
    await expect(readHealth(reader, new AbortController().signal)).resolves.toStrictEqual({ status: 'available' });
    render(<ConnectionMonitor reader={reader} />);
    await advance(0);
    expect(label()).toBe('API respondeu');
    expect(extra).toHaveBeenCalledTimes(0);
  });

  it('ignores a malformed answer from a timed out read', async () => {
    const { reader, reads } = fakeReader();
    render(<ConnectionMonitor reader={reader} />);
    await advance(5000);
    expect(at(reads, 0).signal.aborted).toBe(true);
    at(reads, 0).resolve(null);
    await advance(0);
    expect(label()).toBe('Tempo limite da API');
  });

  it('ignores a malformed answer from a superseded read', async () => {
    const { reader, reads } = fakeReader();
    render(<ConnectionMonitor reader={reader} />);
    await advance(5000);
    retry();
    at(reads, 0).resolve({ status: 'unknown' });
    await advance(0);
    expect(label()).toBe('Verificando API');
    at(reads, 1).resolve({ status: 'available' });
    await advance(0);
    expect(label()).toBe('API respondeu');
  });

  it('ignores a malformed answer from an unmounted read', async () => {
    const { reader, reads } = fakeReader();
    const view = render(<ConnectionMonitor reader={reader} />);
    view.unmount();
    expect(at(reads, 0).signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    at(reads, 0).resolve(null);
    await advance(0);
    expect(reads).toHaveLength(1);
  });

  it('aborts the discarded StrictMode read and keeps the live one', async () => {
    const { reader, reads } = fakeReader();
    render(<StrictMode><ConnectionMonitor reader={reader} /></StrictMode>);
    expect(reads.map((read) => read.signal.aborted)).toEqual([true, false]);
    at(reads, 0).resolve(null);
    at(reads, 1).resolve({ status: 'available' });
    await advance(0);
    expect(label()).toBe('API respondeu');
  });

  it('is local as soon as its reader is gone, even without a remount', async () => {
    const { reader, reads } = fakeReader();
    const view = render(<ConnectionMonitor reader={reader} />);
    await advance(5000);
    retry();
    view.rerender(<ConnectionMonitor reader={null} />);
    expect(label()).toBe('Modo local');
    expect(at(reads, 1).signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('aborts a pending read when its reader is replaced', async () => {
    const first = fakeReader();
    const second = fakeReader();
    const view = render(<ConnectionMonitor key="a" reader={first.reader} />);
    view.rerender(<ConnectionMonitor key="b" reader={second.reader} />);
    expect(at(first.reads, 0).signal.aborted).toBe(true);
    at(second.reads, 0).resolve({ status: 'response' });
    at(first.reads, 0).resolve({ status: 'available' });
    await advance(0);
    expect(label()).toBe('Resposta inválida');
  });
});
