/**
 * Log sync between devices through Firestore, using its REST API directly
 * (no Firebase SDK): anonymous sign-in, then plain documents.
 *
 *   pair/{code}                     -> { space, expires }   6-digit link codes
 *   spaces/{space}/log/{entryId}    -> one workout
 *   spaces/{space}/meta/config      -> the phone's current sequence, for the watch
 *
 * A "space" is a long random id shared by a person's devices.
 */
import type { HistoryEntry } from './history';

export interface Endpoints {
  signUp: string;
  refresh: string;
  docs: string;
}

export function endpoints(apiKey: string, projectId: string): Endpoints {
  return {
    signUp: `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${apiKey}`,
    refresh: `https://securetoken.googleapis.com/v1/token?key=${apiKey}`,
    docs: `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`,
  };
}

export interface SyncState {
  space?: string;
  refreshToken?: string;
  idToken?: string;
  tokenExp?: number;
  /** Ids of log entries already uploaded from this device. */
  uploaded: string[];
  /** Ids deleted on this device that still need marking as deleted remotely. */
  deletions: string[];
  /** The config JSON last pushed, to avoid rewriting it unchanged. */
  configPushed?: string;
  lastSync?: number;
}

export interface StateStore {
  load(): SyncState;
  save(state: SyncState): void;
}

type Plain = Record<string, string | number | boolean | undefined>;
type FsValue = { stringValue?: string; integerValue?: string; doubleValue?: number; booleanValue?: boolean };

function encode(data: Plain): { fields: Record<string, FsValue> } {
  const fields: Record<string, FsValue> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v === undefined) continue;
    if (typeof v === 'string') fields[k] = { stringValue: v };
    else if (typeof v === 'boolean') fields[k] = { booleanValue: v };
    else if (Number.isInteger(v)) fields[k] = { integerValue: String(v) };
    else fields[k] = { doubleValue: v };
  }
  return { fields };
}

function decode(doc: { fields?: Record<string, FsValue> }): Plain {
  const out: Plain = {};
  for (const [k, v] of Object.entries(doc.fields ?? {})) {
    if (v.stringValue !== undefined) out[k] = v.stringValue;
    else if (v.integerValue !== undefined) out[k] = Number(v.integerValue);
    else if (v.doubleValue !== undefined) out[k] = v.doubleValue;
    else if (v.booleanValue !== undefined) out[k] = v.booleanValue;
  }
  return out;
}

const CODE_TTL_MS = 10 * 60 * 1000;

function parseExercises(json: unknown): HistoryEntry['exercises'] {
  if (typeof json !== 'string') return undefined;
  try {
    const list = JSON.parse(json) as unknown;
    return Array.isArray(list) ? (list as HistoryEntry['exercises']) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * fetch with a 15 s limit. Without it a request the browser froze while the
 * app was in the background can stay pending forever and block every later sync.
 */
const timedFetch: typeof fetch = (input, init) => {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 15_000);
  return fetch(input, { ...init, cache: 'no-store', signal: abort.signal }).finally(() => clearTimeout(timer));
};

export class SyncClient {
  private state: SyncState;

  constructor(
    private ep: Endpoints,
    private store: StateStore,
    private http: typeof fetch = timedFetch,
    private now: () => number = () => Date.now(),
  ) {
    this.state = store.load();
  }

  get linked(): boolean {
    return !!this.state.space;
  }

  get lastSync(): number | undefined {
    return this.state.lastSync;
  }

  private save(): void {
    this.store.save(this.state);
  }

  /* ---------- auth ---------- */

  private async token(): Promise<string> {
    const s = this.state;
    if (s.idToken && (s.tokenExp ?? 0) > this.now() + 60_000) return s.idToken;
    if (s.refreshToken) {
      const res = await this.http(this.ep.refresh, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(s.refreshToken)}`,
      });
      if (res.ok) {
        const j = (await res.json()) as { id_token: string; refresh_token: string; expires_in: string };
        s.idToken = j.id_token;
        s.refreshToken = j.refresh_token;
        s.tokenExp = this.now() + Number(j.expires_in) * 1000;
        this.save();
        return s.idToken;
      }
    }
    const res = await this.http(this.ep.signUp, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ returnSecureToken: true }),
    });
    if (!res.ok) throw new Error(`Sign-in failed (${res.status})`);
    const j = (await res.json()) as { idToken: string; refreshToken: string; expiresIn: string };
    s.idToken = j.idToken;
    s.refreshToken = j.refreshToken;
    s.tokenExp = this.now() + Number(j.expiresIn) * 1000;
    this.save();
    return s.idToken;
  }

  /* ---------- documents ---------- */

  private async call(method: string, path: string, body?: unknown): Promise<Response> {
    return this.http(`${this.ep.docs}/${path}`, {
      method,
      headers: { Authorization: `Bearer ${await this.token()}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  private async getDoc(path: string): Promise<Plain | null> {
    const res = await this.call('GET', path);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Read failed (${res.status})`);
    return decode(await res.json());
  }

  private async setDoc(path: string, data: Plain): Promise<void> {
    const res = await this.call('PATCH', path, encode(data));
    if (!res.ok) throw new Error(`Write failed (${res.status})`);
  }

  private async listDocs(path: string): Promise<Plain[]> {
    const out: Plain[] = [];
    let pageToken = '';
    do {
      const res = await this.call('GET', `${path}?pageSize=300${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`);
      if (!res.ok) throw new Error(`List failed (${res.status})`);
      const j = (await res.json()) as { documents?: { fields?: Record<string, FsValue> }[]; nextPageToken?: string };
      for (const d of j.documents ?? []) out.push(decode(d));
      pageToken = j.nextPageToken ?? '';
    } while (pageToken);
    return out;
  }

  /* ---------- linking ---------- */

  /** Starts a new space on this device. Link other devices with createCode(). */
  enable(): void {
    if (this.state.space) return;
    const bytes = crypto.getRandomValues(new Uint8Array(20));
    this.state.space = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    this.state.uploaded = [];
    this.save();
  }

  /** Forgets the link on this device. The cloud copy and other devices are untouched. */
  unlink(): void {
    this.state = { uploaded: [], deletions: [], refreshToken: this.state.refreshToken };
    this.save();
  }

  /** A 6-digit code, valid for ten minutes, that another device can use to join this space. */
  async createCode(): Promise<string> {
    const space = this.state.space;
    if (!space) throw new Error('Sync is not turned on');
    for (let attempt = 0; attempt < 8; attempt++) {
      const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000;
      const code = String(n).padStart(6, '0');
      const existing = await this.getDoc(`pair/${code}`);
      if (existing && Number(existing.expires) > this.now()) continue;
      await this.setDoc(`pair/${code}`, { space, expires: this.now() + CODE_TTL_MS });
      return code;
    }
    throw new Error('Could not create a link code, try again');
  }

  /** True while a code from createCode() is still waiting to be used. */
  async codePending(code: string): Promise<boolean> {
    const doc = await this.getDoc(`pair/${code}`);
    return !!doc && Number(doc.expires) > this.now();
  }

  /** Joins the space behind a code from another device. Returns false for a wrong or expired code. */
  async join(code: string): Promise<boolean> {
    const clean = code.replace(/\D/g, '');
    if (clean.length !== 6) return false;
    const doc = await this.getDoc(`pair/${clean}`);
    if (!doc || typeof doc.space !== 'string' || Number(doc.expires) < this.now()) return false;
    this.state.space = doc.space;
    this.state.uploaded = [];
    this.state.deletions = [];
    this.state.configPushed = undefined;
    this.save();
    await this.call('DELETE', `pair/${clean}`);
    return true;
  }

  /* ---------- log ---------- */

  /** Call when an entry is deleted locally, so the deletion reaches the other devices. */
  noteDeleted(id: string): void {
    if (!this.state.space) return;
    this.state.deletions.push(id);
    this.state.uploaded = this.state.uploaded.filter((x) => x !== id);
    this.save();
  }

  /** Undo of a delete: the entry stays; if the deletion already went out, the entry is uploaded again. */
  cancelDeleted(id: string): void {
    if (!this.state.space) return;
    this.state.deletions = this.state.deletions.filter((x) => x !== id);
    this.state.uploaded = this.state.uploaded.filter((x) => x !== id);
    this.save();
  }

  /** Call when an entry is edited locally, so the new version is uploaded. */
  noteEdited(id: string): void {
    if (!this.state.space) return;
    this.state.uploaded = this.state.uploaded.filter((x) => x !== id);
    this.save();
  }

  /**
   * Two-way merge of the workout log. An entry edited on two devices keeps the later edit. Uploads local entries and deletions,
   * downloads everything else, and returns the merged log sorted by time.
   * `config`, when given, is published for the watch.
   */
  async sync(local: HistoryEntry[], config?: unknown): Promise<HistoryEntry[]> {
    const space = this.state.space;
    if (!space) return local;
    const base = `spaces/${space}`;
    // Deleted here: never uploaded again, and never taken back from the cloud copy in this sync.
    const deleted = new Set(this.state.deletions);

    for (const id of [...this.state.deletions]) {
      await this.setDoc(`${base}/log/${id}`, { id, deleted: true, at: this.now() });
      this.state.deletions = this.state.deletions.filter((x) => x !== id);
      this.save();
    }

    const uploaded = new Set(this.state.uploaded);
    for (const e of local) {
      if (uploaded.has(e.id) || deleted.has(e.id)) continue;
      // The per-exercise breakdown travels as one JSON string; documents hold flat fields only.
      const { exercises, ...flat } = e;
      await this.setDoc(`${base}/log/${e.id}`, {
        ...flat,
        exercisesJson: exercises ? JSON.stringify(exercises) : undefined,
        source: e.source ?? 'phone',
        deleted: false,
      });
      uploaded.add(e.id);
      this.state.uploaded = [...uploaded];
      this.save();
    }

    const byId = new Map(local.map((e) => [e.id, e]));
    for (const doc of await this.listDocs(`${base}/log`)) {
      const id = String(doc.id ?? '');
      if (!id) continue;
      if (doc.deleted === true || deleted.has(id)) {
        byId.delete(id);
        uploaded.delete(id);
        continue;
      }
      uploaded.add(id);
      const mine = byId.get(id);
      if (mine && (mine.updatedAt ?? 0) >= Number(doc.updatedAt ?? 0)) continue;
      byId.set(id, {
        id,
        at: Number(doc.at),
        sequenceId: String(doc.sequenceId ?? 'default'),
        sequenceName: String(doc.sequenceName ?? ''),
        rounds: Number(doc.rounds),
        plannedRounds: Number(doc.plannedRounds),
        reps: Number(doc.reps),
        minutes: Number(doc.minutes),
        difficulty: doc.difficulty === undefined ? undefined : Number(doc.difficulty),
        source: doc.source === undefined ? undefined : String(doc.source),
        updatedAt: doc.updatedAt === undefined ? undefined : Number(doc.updatedAt),
        // An edit made on the watch does not carry the breakdown; keep the local one then.
        exercises: parseExercises(doc.exercisesJson) ?? mine?.exercises,
      });
    }
    this.state.uploaded = [...uploaded];

    if (config !== undefined) {
      const json = JSON.stringify(config);
      if (json !== this.state.configPushed) {
        await this.setDoc(`${base}/meta/config`, { json, updatedAt: this.now() });
        this.state.configPushed = json;
      }
    }

    this.state.lastSync = this.now();
    this.save();
    return [...byId.values()].sort((a, b) => a.at - b.at);
  }
}

const STATE_KEY = 'kbflow.sync.v1';

export const localStateStore: StateStore = {
  load() {
    try {
      const s = JSON.parse(localStorage.getItem(STATE_KEY) ?? '{}') as Partial<SyncState>;
      return { ...s, uploaded: s.uploaded ?? [], deletions: s.deletions ?? [] };
    } catch {
      return { uploaded: [], deletions: [] };
    }
  },
  save(state) {
    try {
      localStorage.setItem(STATE_KEY, JSON.stringify(state));
    } catch {
      /* ignore */
    }
  },
};
