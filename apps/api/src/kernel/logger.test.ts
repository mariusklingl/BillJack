import { describe, expect, it } from 'vitest';
import { createLogger } from './logger.ts';

function capture(secrets: string[] = []) {
  const lines: string[] = [];
  const logger = createLogger({
    sink: (line) => lines.push(line),
    level: 'debug',
    secrets,
    now: () => new Date('2027-03-05T09:30:00.000Z'),
  });
  return { logger, lines, text: () => lines.join('\n') };
}

describe('logger', () => {
  it('writes one JSON line with time, level, message and fields', () => {
    const { logger, lines } = capture();
    logger.child({ component: 'test' }).info('started', { port: 3000 });
    expect(JSON.parse(lines[0] ?? '')).toEqual({
      time: '2027-03-05T09:30:00.000Z',
      level: 'info',
      msg: 'started',
      component: 'test',
      port: 3000,
    });
  });

  it('never writes values of sensitive fields', () => {
    const { logger, text } = capture();
    logger.info('request', {
      password: 'erfunden-1',
      apiKey: 'erfunden-2',
      body: { name: 'erfunden-3' },
      mailText: 'erfunden-4',
      sessionToken: 'erfunden-5',
      iban: 'erfunden-6',
    });
    for (let i = 1; i <= 6; i += 1) expect(text()).not.toContain(`erfunden-${i}`);
    expect(text()).toContain('[REDACTED]');
  });

  it('masks configured secrets, IBANs, mail addresses, bearer tokens and URL passwords anywhere', () => {
    const { logger, text } = capture(['master-key-erfunden-base64']);
    const error = new Error(
      'failed for DE00 1234 5678 9012 3456 78 / jana@nordlicht.example with master-key-erfunden-base64',
      { cause: new Error('postgres://billjack_app:geheim@db:5432/billjack') },
    );
    logger.error('boom', { error, header: 'Bearer abc.def.ghi', note: 'DE00123456789012345678' });
    const output = text();
    expect(output).not.toMatch(/DE00|nordlicht|master-key-erfunden|geheim|abc\.def/);
    expect(output).toContain('[IBAN]');
    expect(output).toContain('[EMAIL]');
  });

  it('respects the level', () => {
    const lines: string[] = [];
    const logger = createLogger({ sink: (line) => lines.push(line), level: 'warn' });
    logger.info('hidden');
    logger.warn('shown');
    expect(lines).toHaveLength(1);
  });
});
