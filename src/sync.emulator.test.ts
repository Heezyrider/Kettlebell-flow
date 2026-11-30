/**
 * Integration test against the Firebase emulators (real REST shapes and the
 * real firestore.rules). Skipped unless VITE_FIREBASE_EMULATOR=1:
 *
 *   firebase emulators:start --project demo-kb --only auth,firestore
 *   VITE_FIREBASE_EMULATOR=1 npx vitest run src/sync.emulator.test.ts
 */
import { describe, expect, it } from 'vitest';
import type { HistoryEntry } from './history';
import { SyncClient, type Endpoints, type SyncState, type StateStore } from './sync';

const EP: Endpoints = {
  signUp: 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake',
  refresh: 'http://127.0.0.1:9099/securetoken.googleapis.com/v1/token?key=fake',
  docs: 'http://127.0.0.1:8080/v1/projects/demo-kb/databases/(default)/documents',
};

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

const entry = (id: string, at: number, difficulty?: number): HistoryEntry => ({
  id,
  at,
  sequenceId: 'default',
  sequenceName: 'Kettlebell Flow',
  rounds: 5,
  plannedRounds: 5,
  reps: 275,
  minutes: 30,
  difficulty,
});

describe.skipIf(!import.meta.env.VITE_FIREBASE_EMULATOR)('SyncClient against the emulators', () => {
  it('links, merges, edits and deletes', async () => {
    const tag = Date.now().toString(36);
    const phoneStore = memoryStore();
    const phone = new SyncClient(EP, phoneStore);
    const watch = new SyncClient(EP, memoryStore());
    phone.enable();
    const code = await phone.createCode();
    expect(await watch.join(code)).toBe(true);
    expect(await watch.join(code)).toBe(false);

    let phoneLog = await phone.sync([entry(`a${tag}`, 1000, 2)], { rounds: 5 });
    let watchLog = await watch.sync([{ ...entry(`b${tag}`, 2000), source: 'watch' }]);
    phoneLog = await phone.sync(phoneLog);
    expect(phoneLog.map((e) => e.id)).toEqual([`a${tag}`, `b${tag}`]);
    expect(watchLog[0]).toMatchObject({ difficulty: 2, source: 'phone', reps: 275 });
    expect(phoneLog[1].difficulty).toBeUndefined();

    watchLog = watchLog.map((e) => (e.id === `a${tag}` ? { ...e, difficulty: 6, updatedAt: Date.now() } : e));
    watch.noteEdited(`a${tag}`);
    await watch.sync(watchLog);
    phoneLog = await phone.sync(phoneLog);
    expect(phoneLog[0].difficulty).toBe(6);

    phone.noteDeleted(`b${tag}`);
    phoneLog = await phone.sync(phoneLog.filter((e) => e.id !== `b${tag}`));
    watchLog = await watch.sync(watchLog);
    expect(watchLog.map((e) => e.id)).toEqual([`a${tag}`]);

    // Token refresh path: drop the id token and sync again.
    phoneStore.state.idToken = undefined;
    const refreshed = new SyncClient(EP, phoneStore);
    expect((await refreshed.sync(phoneLog)).length).toBe(1);
  });

  it('rules: no access without sign-in, and spaces and codes cannot be listed', async () => {
    const anon = await fetch(`${EP.docs}/spaces/${'x'.repeat(40)}/log`);
    expect(anon.status).toBe(403);

    const res = await fetch(EP.signUp, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"returnSecureToken":true}' });
    const { idToken } = (await res.json()) as { idToken: string };
    const auth = { Authorization: `Bearer ${idToken}` };
    expect((await fetch(`${EP.docs}/pair?pageSize=10`, { headers: auth })).status).toBe(403);
    expect((await fetch(`${EP.docs}/spaces?pageSize=10&showMissing=true`, { headers: auth })).status).toBe(403);
    expect((await fetch(`${EP.docs}/spaces/short/log`, { headers: auth })).status).toBe(403);
  });
});
