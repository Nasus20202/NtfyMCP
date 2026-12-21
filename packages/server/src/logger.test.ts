import { describe, expect, it, vi } from 'vitest';

import { consoleSink, createLogger, type LogLevel, silentLogger } from './logger.ts';

function capture(level: LogLevel) {
  const lines: [LogLevel, Record<string, unknown>][] = [];
  const logger = createLogger(level, (l, line) =>
    lines.push([l, JSON.parse(line) as Record<string, unknown>]),
  );
  return { logger, lines };
}

describe('createLogger', () => {
  it('writes structured JSON lines', () => {
    const { logger, lines } = capture('info');
    logger.info('hello', { a: 1 });
    expect(lines).toHaveLength(1);
    expect(lines[0]?.[1]).toMatchObject({ level: 'info', msg: 'hello', a: 1 });
    expect(typeof lines[0]?.[1].time).toBe('string');
  });

  it('drops messages below the configured level', () => {
    const { logger, lines } = capture('warn');
    logger.debug('d');
    logger.info('i');
    logger.warn('w');
    logger.error('e');
    expect(lines.map(([l]) => l)).toEqual(['warn', 'error']);
  });

  it('child loggers add their fields to every line, and call fields win', () => {
    const { logger, lines } = capture('info');
    const child = logger.child({ ip: '1.2.3.4', tokenId: 'abc' });
    child.info('one');
    child.child({ extra: true }).info('two', { ip: 'override' });
    logger.info('parent');

    expect(lines[0]?.[1]).toMatchObject({ msg: 'one', ip: '1.2.3.4', tokenId: 'abc' });
    expect(lines[1]?.[1]).toMatchObject({ msg: 'two', ip: 'override', tokenId: 'abc', extra: true });
    expect(lines[2]?.[1]).not.toHaveProperty('ip');
  });
});

describe('consoleSink', () => {
  it('writes each level to the matching console method', () => {
    const spies = (['debug', 'info', 'warn', 'error'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => undefined),
    );
    const logger = createLogger('debug', consoleSink);
    logger.debug('d');
    logger.info('i');
    logger.warn('w');
    logger.error('e');
    for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  });
});

describe('silentLogger', () => {
  it('writes nothing, and its children are silent too', () => {
    const spy = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    silentLogger.debug('x');
    silentLogger.info('x');
    silentLogger.warn('x');
    silentLogger.error('x');
    expect(silentLogger.child({ a: 1 })).toBe(silentLogger);
    expect(spy).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});
