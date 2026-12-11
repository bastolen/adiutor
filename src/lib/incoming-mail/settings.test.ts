/**
 * @file Tests for the incoming mailbox's rules: what a page may show, the
 * mailbox `IMAP_URL` names, what production refuses, and a failed login's
 * kind.
 */
import { describe, expect, it } from 'vitest';

import {
  FOLDER_REFUSED_CODE,
  type ImapConfig,
  imapFailureOf,
  imapProblems,
  imapUrlConfig,
  imapView,
} from './settings';

/** A mailbox saved in Settings. */
const SAVED: ImapConfig = {
  host: 'imap.adiutor.test',
  port: 993,
  security: 'tls',
  username: 'replies@adiutor.test',
  password: 'secret-password',
  replyAddress: 'support@adiutor.test',
};

describe('imapView', () => {
  it('shows everything but the password, and whether there is one', () => {
    const view = imapView(SAVED);

    expect(view).toEqual({
      host: 'imap.adiutor.test',
      port: 993,
      security: 'tls',
      username: 'replies@adiutor.test',
      replyAddress: 'support@adiutor.test',
      hasPassword: true,
    });
    expect(JSON.stringify(view)).not.toContain('secret-password');
    expect(imapView({ ...SAVED, password: '' }).hasPassword).toBe(false);
  });
});

describe('imapUrlConfig', () => {
  it('reads TLS from imaps://, with its usual port', () => {
    expect(imapUrlConfig('imaps://replies:secret@imap.adiutor.test')).toEqual({
      host: 'imap.adiutor.test',
      port: 993,
      security: 'tls',
      username: 'replies',
      password: 'secret',
    });
  });

  it('reads STARTTLS from imap:// with requireTLS=true, with its usual port', () => {
    expect(imapUrlConfig('imap://replies:secret@imap.adiutor.test?requireTLS=true')).toMatchObject({
      port: 143,
      security: 'starttls',
    });
  });

  it('reads neither from a plain imap://', () => {
    expect(imapUrlConfig('imap://replies:secret@localhost')).toMatchObject({
      host: 'localhost',
      port: 143,
      security: 'none',
    });
    expect(imapUrlConfig('imap://replies:secret@localhost?requireTLS=false')?.security).toBe(
      'none',
    );
  });

  it('takes the port the URL names', () => {
    expect(imapUrlConfig('imaps://replies:secret@imap.adiutor.test:1993')?.port).toBe(1993);
  });

  it('decodes a percent-encoded user and password', () => {
    expect(
      imapUrlConfig('imaps://replies%40adiutor.test:p%40ss%2Fw%3Ard@imap.adiutor.test'),
    ).toMatchObject({ username: 'replies@adiutor.test', password: 'p@ss/w:rd' });
  });

  it('reads no mailbox from a URL without a password, as a mailbox always signs in', () => {
    expect(imapUrlConfig('imaps://replies@imap.adiutor.test')).toBeNull();
  });

  it('gives nothing for a URL without a user, another protocol, garbage or bad encoding', () => {
    expect(imapUrlConfig('imaps://imap.adiutor.test')).toBeNull();
    expect(imapUrlConfig('smtp://replies:secret@imap.adiutor.test')).toBeNull();
    expect(imapUrlConfig('https://replies:secret@imap.adiutor.test')).toBeNull();
    expect(imapUrlConfig('not a url')).toBeNull();
    expect(imapUrlConfig('')).toBeNull();
    expect(imapUrlConfig('imaps://replies:p%ZZ@imap.adiutor.test')).toBeNull();
  });
});

describe('imapProblems', () => {
  it('asks production for a secured connection, except to a mailbox on this computer', () => {
    const plain = { host: 'imap.adiutor.test', security: 'none' } as const;

    expect(imapProblems(plain, { production: true })).toEqual(['tlsRequired']);
    expect(imapProblems({ ...plain, host: 'localhost' }, { production: true })).toEqual([]);
    expect(imapProblems({ ...plain, host: '127.0.0.1' }, { production: true })).toEqual([]);
  });

  it('accepts TLS and STARTTLS anywhere', () => {
    ['tls', 'starttls'].forEach((security) => {
      expect(
        imapProblems(
          { host: 'imap.adiutor.test', security: security as 'tls' | 'starttls' },
          { production: true },
        ),
      ).toEqual([]);
    });
  });

  it('asks nothing outside production', () => {
    expect(
      imapProblems({ host: 'imap.adiutor.test', security: 'none' }, { production: false }),
    ).toEqual([]);
  });
});

describe('imapFailureOf', () => {
  it('names a refused login and a failed TLS handshake by imapflow’s flags', () => {
    expect(imapFailureOf(Object.assign(new Error('x'), { authenticationFailed: true }))).toBe(
      'loginRefused',
    );
    expect(imapFailureOf(Object.assign(new Error('x'), { tlsFailed: true }))).toBe('tls');
  });

  it('names a refused folder', () => {
    expect(imapFailureOf(Object.assign(new Error('x'), { code: FOLDER_REFUSED_CODE }))).toBe(
      'folder',
    );
  });

  it('names every timeout', () => {
    ['CONNECT_TIMEOUT', 'GREETING_TIMEOUT', 'UPGRADE_TIMEOUT', 'ETIMEOUT', 'ETIMEDOUT'].forEach(
      (code) => {
        expect(imapFailureOf(Object.assign(new Error('x'), { code })), code).toBe('timedOut');
      },
    );
  });

  it('names a certificate that couldn’t be trusted as a TLS failure', () => {
    ['DEPTH_ZERO_SELF_SIGNED_CERT', 'CERT_HAS_EXPIRED', 'ERR_TLS_CERT_ALTNAME_INVALID'].forEach(
      (code) => {
        expect(imapFailureOf(Object.assign(new Error('x'), { code })), code).toBe('tls');
      },
    );
  });

  it('names a server that couldn’t be reached', () => {
    ['ECONNREFUSED', 'ENOTFOUND', 'EHOSTUNREACH', 'NoConnection'].forEach((code) => {
      expect(imapFailureOf(Object.assign(new Error('x'), { code })), code).toBe('unreachable');
    });
  });

  it('gives nothing for an error that isn’t a mailbox’s, or isn’t an error', () => {
    expect(imapFailureOf(Object.assign(new Error('x'), { code: 'ESOMETHINGELSE' }))).toBeNull();
    expect(imapFailureOf(new Error('x'))).toBeNull();
    expect(imapFailureOf(Object.assign(new Error('x'), { code: 42 }))).toBeNull();
    expect(imapFailureOf(null)).toBeNull();
    expect(imapFailureOf(undefined)).toBeNull();
    expect(imapFailureOf('refused')).toBeNull();
  });
});
