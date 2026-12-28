import { once } from 'node:events';
import { createServer } from 'node:http';
import { Pool } from 'pg';
import { pino } from 'pino';
import { afterEach, expect, it, vi } from 'vitest';
import { shutdown } from '../../src/shutdown.js';

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('forces exit only after 10 seconds if the server cannot drain', () => {
  vi.useFakeTimers();
  const server = createServer();
  vi.spyOn(server, 'listening', 'get').mockReturnValue(true);
  vi.spyOn(server, 'close').mockReturnValue(server);
  const pool = new Pool();
  const end = vi.spyOn(pool, 'end');
  const exit = vi.spyOn(process, 'exit').mockImplementation(() => {
    throw new Error('forced exit');
  });

  const log = pino({ level: 'silent' });
  shutdown(server, pool, log);
  vi.advanceTimersByTime(9_999);
  expect(exit).not.toHaveBeenCalled();
  expect(end).not.toHaveBeenCalled();
  expect(() => vi.advanceTimersByTime(1)).toThrow('forced exit');
  expect(exit).toHaveBeenCalledWith(1);
});

it('closes the pool once and cancels the timeout after a clean shutdown', async () => {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const pool = new Pool();
  const end = vi.spyOn(pool, 'end');
  const log = pino({ level: 'silent' });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const closed = once(server, 'close');
  shutdown(server, pool, log);
  shutdown(server, pool, log);
  await closed;
  await vi.advanceTimersByTimeAsync(0);
  expect(end).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it('reports a pool shutdown failure without exposing the driver error', async () => {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const pool = new Pool();
  const log = pino({ level: 'silent' });
  const originalCode = process.exitCode;
  const report = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(pool, 'end').mockRejectedValue(new Error('private driver error'));
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    const closed = once(server, 'close');
    shutdown(server, pool, log);
    await closed;
    await vi.advanceTimersByTimeAsync(0);
    expect(process.exitCode).toBe(1);
    expect(report).toHaveBeenCalledExactlyOnceWith('Database pool shutdown failed.');
  } finally {
    process.exitCode = originalCode;
  }
});
