import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AuthService,
  CODE_TTL_MS,
  MAX_CODE_ATTEMPTS,
  MAX_REQUESTS_PER_HOUR,
  RESEND_COOLDOWN_MS,
  SESSION_TTL_MS,
  normalizeEmail,
} from '../src/server/auth.ts';
import { openDatabase } from '../src/server/db.ts';
import { HttpError } from '../src/server/http.ts';
import type { MailMessage, Mailer } from '../src/server/mailer.ts';
import { UserStore } from '../src/server/users.ts';

let now: number;
let sent: MailMessage[];
let auth: AuthService;
let store: UserStore;
let codes: string[];

const mailer: Mailer = {
  send(message) {
    sent.push(message);
    return Promise.resolve();
  },
};

beforeEach(() => {
  now = 1_000_000_000;
  sent = [];
  codes = [];
  let n = 0;
  store = new UserStore(openDatabase(':memory:'));
  auth = new AuthService({
    store,
    mailer,
    now: (): number => now,
    generateCode: (): string => {
      const code = String(100000 + n++);
      codes.push(code);
      return code;
    },
    generateToken: (): string => `token-${String(n++)}`,
  });
});

async function login(email: string): Promise<string> {
  await auth.requestCode(email);
  return auth.verifyCode(email, codes.at(-1)).token;
}

function status(fn: () => unknown): number | undefined {
  try {
    fn();
  } catch (err) {
    return err instanceof HttpError ? err.status : undefined;
  }
  return undefined;
}

describe('normalizeEmail', () => {
  it('trims and lowercases', () => {
    assert.equal(normalizeEmail('  Me@Example.COM '), 'me@example.com');
  });

  it('rejects malformed addresses', () => {
    for (const bad of ['', 'x', 'a@b', 'a b@c.de', '@c.de', 42, null, `${'a'.repeat(250)}@b.cd`]) {
      assert.equal(
        status(() => normalizeEmail(bad)),
        400,
        String(bad),
      );
    }
  });
});

describe('requestCode', () => {
  it('emails the code and never stores it in plain text', async () => {
    await auth.requestCode('me@example.com');
    assert.equal(sent.length, 1);
    assert.equal(sent[0]?.to, 'me@example.com');
    assert.match(sent[0].text, /100000/);
    assert.notEqual(store.getCode('me@example.com')?.codeHash, '100000');
  });

  it('enforces a resend cooldown', async () => {
    await auth.requestCode('me@example.com');
    await assert.rejects(auth.requestCode('me@example.com'), { status: 429 });
    now += RESEND_COOLDOWN_MS;
    await auth.requestCode('me@example.com');
    assert.equal(sent.length, 2);
  });

  it('caps requests per hour', async () => {
    for (let i = 0; i < MAX_REQUESTS_PER_HOUR; i++) {
      await auth.requestCode('me@example.com');
      now += RESEND_COOLDOWN_MS;
    }
    await assert.rejects(auth.requestCode('me@example.com'), { status: 429 });
    now += 60 * 60 * 1000;
    await auth.requestCode('me@example.com');
  });

  it('surfaces mail failures as 502', async () => {
    const failing = new AuthService({
      store,
      now: (): number => now,
      mailer: { send: (): Promise<void> => Promise.reject(new Error('smtp down')) },
    });
    const log = console.error;
    console.error = (): void => undefined;
    try {
      await assert.rejects(failing.requestCode('me@example.com'), { status: 502 });
    } finally {
      console.error = log;
    }
  });
});

describe('verifyCode', () => {
  it('registers a new user with a default nickname and starts a session', async () => {
    await auth.requestCode('Me@Example.com');
    const { token, user } = auth.verifyCode('me@example.com', '100000');
    assert.equal(user.email, 'me@example.com');
    assert.match(user.nickname, /^Student-[2-9a-hjkmnp-z]{4}$/);
    assert.equal(auth.userForToken(token)?.id, user.id);
  });

  it('signs an existing user back in to the same account', async () => {
    const first = auth.userForToken(await login('me@example.com'));
    now += RESEND_COOLDOWN_MS;
    const second = auth.userForToken(await login('me@example.com'));
    assert.equal(first?.id, second?.id);
  });

  it('accepts a code with spaces', async () => {
    await auth.requestCode('me@example.com');
    auth.verifyCode('me@example.com', ' 100 000 ');
  });

  it('rejects wrong, malformed and replayed codes', async () => {
    await auth.requestCode('me@example.com');
    assert.equal(
      status(() => auth.verifyCode('me@example.com', '000000')),
      400,
    );
    assert.equal(
      status(() => auth.verifyCode('me@example.com', 'abc')),
      400,
    );
    auth.verifyCode('me@example.com', '100000');
    assert.equal(
      status(() => auth.verifyCode('me@example.com', '100000')),
      400,
    );
  });

  it('rejects expired codes', async () => {
    await auth.requestCode('me@example.com');
    now += CODE_TTL_MS;
    assert.equal(
      status(() => auth.verifyCode('me@example.com', '100000')),
      400,
    );
  });

  it('locks a code after too many wrong attempts, even if the right one follows', async () => {
    await auth.requestCode('me@example.com');
    for (let i = 0; i < MAX_CODE_ATTEMPTS; i++) {
      assert.equal(
        status(() => auth.verifyCode('me@example.com', '000000')),
        400,
      );
    }
    assert.equal(
      status(() => auth.verifyCode('me@example.com', '100000')),
      400,
    );
  });

  it('does not accept a code issued for another email', async () => {
    await auth.requestCode('a@example.com');
    assert.equal(
      status(() => auth.verifyCode('b@example.com', '100000')),
      400,
    );
  });
});

describe('sessions', () => {
  it('expire after the session lifetime', async () => {
    const token = await login('me@example.com');
    now += SESSION_TTL_MS;
    assert.equal(auth.userForToken(token), undefined);
  });

  it('end on logout', async () => {
    const token = await login('me@example.com');
    auth.logout(token);
    assert.equal(auth.userForToken(token), undefined);
  });

  it('are unknown for garbage tokens', () => {
    assert.equal(auth.userForToken('nope'), undefined);
  });
});

describe('setNickname', () => {
  async function user(
    email: string,
  ): Promise<NonNullable<ReturnType<AuthService['userForToken']>>> {
    const found = auth.userForToken(await login(email));
    assert.ok(found);
    return found;
  }

  it('changes the nickname and persists it', async () => {
    const me = await user('me@example.com');
    const updated = auth.setNickname(me, '  Ada  ');
    assert.equal(updated.nickname, 'Ada');
    assert.equal(store.findById(me.id)?.nickname, 'Ada');
  });

  it('allows keeping or re-casing your own nickname', async () => {
    const me = auth.setNickname(await user('me@example.com'), 'Ada');
    assert.equal(auth.setNickname(me, 'ADA').nickname, 'ADA');
  });

  it('rejects nicknames taken by someone else, case-insensitively', async () => {
    auth.setNickname(await user('a@example.com'), 'Ada');
    now += RESEND_COOLDOWN_MS;
    const other = await user('b@example.com');
    assert.equal(
      status(() => auth.setNickname(other, 'aDa')),
      409,
    );
  });

  it('rejects invalid nicknames', async () => {
    const me = await user('me@example.com');
    for (const bad of ['', 'a', 'x'.repeat(25), '<b>hi</b>', 'a\nb', 7, null]) {
      assert.equal(
        status(() => auth.setNickname(me, bad)),
        400,
        String(bad),
      );
    }
  });
});
