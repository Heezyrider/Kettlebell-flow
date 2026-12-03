import { describe, expect, it } from 'vitest';
import type { HistoryEntry } from './history';
import { SyncClient, type Endpoints, type SyncState, type StateStore } from './sync';

const EP: Endpoints = { signUp: 'https://auth/signUp', refresh: 'https://auth/refresh', docs: 'https://fs/documents' };

/** In-memory stand-in for the Identity Toolkit and Firestore REST endpoints. */
function fakeBackend() {
  const docs = new Map<string, unknown>();
  let users = 0;
  const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status });
  const http = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    if (url === EP.signUp) return json(200, { idToken: `t${++users}`, refreshToken: `r${users}`, expiresIn: '3600' });
    if (url === EP.refresh) return json(200, { id_token: 'refreshed', refresh_token: 'r', expires_in: '3600' });
    if (!(init?.headers as Record<string, string>)?.Authorization) return json(401, {});
    const [path, query] = url.slice(EP.docs.length + 1).split('?');
    if (method === 'PATCH') {
      docs.set(path, JSON.parse(String(init?.body)));
      return json(200, {});
    }
    if (method === 'DELETE') {
      docs.delete(path);
      return json(200, {});
    }
    if (docs.has(path)) return json(200, docs.get(path));
    if (query?.startsWith('pageSize')) {
      const found = [...docs.entries()].filter(([k]) => k.startsWith(`${path}/`) && !k.slice(path.length + 1).includes('/'));
      return json(200, { documents: found.map(([, v]) => v) });
    }
    return json(404, {});
  }) as typeof fetch;
  return { docs, http };
}

function memoryStore(): StateStore & { state: SyncState } {
  const store = {
    state: { uploaded: [], deletions: [] } as SyncState,
    load: () => store.state,
    save: (s: SyncState) => {
      store.state = JSON.parse(JSON.stringify(s));
    },
  };
  return store;
}

const entry = (id: string, at: number, extra: Partial<HistoryEntry> = {}): HistoryEntry => ({
  id,
  at,
  sequenceId: 'default',
  sequenceName: 'Kettlebell Flow',
  rounds: 5,
  plannedRounds: 5,
  reps: 275,
  minutes: 30,
  difficulty: 2,
  ...extra,
});

describe('SyncClient', () => {
  it('links a second device with a code and merges both logs', async () => {
    const backend = fakeBackend();
    const phone = new SyncClient(EP, memoryStore(), backend.http);
    const watch = new SyncClient(EP, memoryStore(), backend.http);

    phone.enable();
    const code = await phone.createCode();
    expect(code).toMatch(/^\d{6}$/);
    expect(await watch.join('000000') || code === '000000').toBe(code === '000000');
    expect(await phone.codePending(code)).toBe(true);
    expect(await watch.join(code)).toBe(true);
    expect(await phone.codePending(code)).toBe(false);
    expect(await watch.join(code)).toBe(false); // codes are single-use

    const breakdown = [{ exercise: 'rows', reps: 25 }, { exercise: 'swings', reps: 250 }];
    let phoneLog = await phone.sync([entry('a', 1000, { exercises: breakdown })]);
    let watchLog = await watch.sync([entry('b', 2000, { source: 'watch', difficulty: undefined })]);
    expect(watchLog[0].exercises).toEqual(breakdown);
    phoneLog = await phone.sync(phoneLog);

    expect(watchLog.map((e) => e.id)).toEqual(['a', 'b']);
    expect(phoneLog.map((e) => e.id)).toEqual(['a', 'b']);
    expect(phoneLog[1]).toMatchObject({ source: 'watch', reps: 275, plannedRounds: 5 });
    expect(phoneLog[1].difficulty).toBeUndefined();
    expect(watchLog[0]).toMatchObject({ source: 'phone', difficulty: 2 });
  });

  it('rejects an expired code', async () => {
    const backend = fakeBackend();
    let time = 1_000_000;
    const phone = new SyncClient(EP, memoryStore(), backend.http, () => time);
    const watch = new SyncClient(EP, memoryStore(), backend.http, () => time);
    phone.enable();
    const code = await phone.createCode();
    time += 11 * 60 * 1000;
    expect(await watch.join(code)).toBe(false);
  });

  it('propagates deletions and does not bring deleted entries back', async () => {
    const backend = fakeBackend();
    const phone = new SyncClient(EP, memoryStore(), backend.http);
    const watch = new SyncClient(EP, memoryStore(), backend.http);
    phone.enable();
    await watch.join(await phone.createCode());

    let phoneLog = await phone.sync([entry('a', 1000), entry('b', 2000)]);
    let watchLog = await watch.sync([]);
    expect(watchLog).toHaveLength(2);

    phone.noteDeleted('a');
    phoneLog = await phone.sync(phoneLog.filter((e) => e.id !== 'a'));
    watchLog = await watch.sync(watchLog);
    phoneLog = await phone.sync(phoneLog);

    expect(phoneLog.map((e) => e.id)).toEqual(['b']);
    expect(watchLog.map((e) => e.id)).toEqual(['b']);
  });

  it('keeps a deleted entry gone when a sync runs during the Undo window', async () => {
    const backend = fakeBackend();
    const phone = new SyncClient(EP, memoryStore(), backend.http);
    phone.enable();
    let log = await phone.sync([entry('a', 1000), entry('b', 2000)]);

    // Delete "a": recorded at once. A sync during the 5 s Undo window must not bring it back.
    phone.noteDeleted('a');
    log = log.filter((e) => e.id !== 'a');
    log = await phone.sync(log);
    expect(log.map((e) => e.id)).toEqual(['b']);
    // The window ends: another sync, still gone, and gone in the cloud too.
    log = await phone.sync(log);
    expect(log.map((e) => e.id)).toEqual(['b']);
    const fresh = new SyncClient(EP, memoryStore(), backend.http);
    await fresh.join(await phone.createCode());
    expect((await fresh.sync([])).map((e) => e.id)).toEqual(['b']);
  });

  it('does not re-upload an entry whose deletion is being sent, even if the log still holds it', async () => {
    // The reported bug: a sync brought the deleted entry back into the local log, then the
    // deletion was sent and the same sync uploaded the entry again, undoing the deletion.
    const backend = fakeBackend();
    const phone = new SyncClient(EP, memoryStore(), backend.http);
    phone.enable();
    const log = await phone.sync([entry('a', 1000), entry('b', 2000)]);
    phone.noteDeleted('a');
    const after = await phone.sync(log); // log still contains "a"
    expect(after.map((e) => e.id)).toEqual(['b']);
    const fresh = new SyncClient(EP, memoryStore(), backend.http);
    await fresh.join(await phone.createCode());
    expect((await fresh.sync([])).map((e) => e.id)).toEqual(['b']);
  });

  it('puts an entry back everywhere when its delete is undone, even after the deletion went out', async () => {
    const backend = fakeBackend();
    const phone = new SyncClient(EP, memoryStore(), backend.http);
    phone.enable();
    let log = await phone.sync([entry('a', 1000), entry('b', 2000)]);
    phone.noteDeleted('a');
    log = await phone.sync(log.filter((e) => e.id !== 'a'));
    // Undo: the entry is restored locally and must be uploaded again.
    phone.cancelDeleted('a');
    log = await phone.sync([entry('a', 1000), ...log]);
    expect(log.map((e) => e.id)).toEqual(['a', 'b']);
    const fresh = new SyncClient(EP, memoryStore(), backend.http);
    await fresh.join(await phone.createCode());
    expect((await fresh.sync([])).map((e) => e.id)).toEqual(['a', 'b']);
  });

  it('propagates edits, later edit wins', async () => {
    const backend = fakeBackend();
    const phone = new SyncClient(EP, memoryStore(), backend.http);
    const watch = new SyncClient(EP, memoryStore(), backend.http);
    phone.enable();
    await watch.join(await phone.createCode());
    let phoneLog = await phone.sync([entry('a', 1000, { difficulty: 2 })]);
    let watchLog = await watch.sync([]);

    watchLog = watchLog.map((e) => ({ ...e, difficulty: 5, updatedAt: 5000 }));
    watch.noteEdited('a');
    watchLog = await watch.sync(watchLog);
    phoneLog = await phone.sync(phoneLog);
    expect(phoneLog[0].difficulty).toBe(5);

    phoneLog = phoneLog.map((e) => ({ ...e, difficulty: 3, updatedAt: 9000 }));
    phone.noteEdited('a');
    phoneLog = await phone.sync(phoneLog);
    watchLog = await watch.sync(watchLog);
    expect(watchLog[0].difficulty).toBe(3);
    expect(watchLog).toHaveLength(1);
  });

  it('uploads each entry once and publishes the config only when it changes', async () => {
    const backend = fakeBackend();
    const writes: string[] = [];
    const http = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'PATCH') writes.push(String(input).split('/documents/')[1]);
      return backend.http(input, init);
    }) as typeof fetch;
    const phone = new SyncClient(EP, memoryStore(), http);
    phone.enable();
    const log = [entry('a', 1000)];
    await phone.sync(log, { rounds: 5 });
    await phone.sync(log, { rounds: 5 });
    await phone.sync(log, { rounds: 6 });
    expect(writes.filter((w) => w.includes('/log/a'))).toHaveLength(1);
    expect(writes.filter((w) => w.endsWith('/meta/config'))).toHaveLength(2);
  });

  it('does nothing when sync is off', async () => {
    const backend = fakeBackend();
    const phone = new SyncClient(EP, memoryStore(), backend.http);
    const log = [entry('a', 1000)];
    expect(await phone.sync(log)).toBe(log);
    expect(backend.docs.size).toBe(0);
  });
});
