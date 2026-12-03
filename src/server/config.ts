import path from 'node:path';

export interface Config {
  port: number;
  host: string;
  dataDir: string;
  staticDir: string;
  /** SMTP connection URL for login emails, e.g. smtps://user:pass@smtp.example.com. */
  smtpUrl: string | null;
  mailFrom: string;
  /** Whether login codes may be printed to the console when no SMTP server is configured. */
  allowConsoleMailer: boolean;
  trustProxy: boolean;
}

function parsePort(raw: string | undefined): number {
  if (raw === undefined || raw === '') return 3000;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`Invalid PORT: ${raw}`);
  }
  return port;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const smtpUrl = env.SMTP_URL;
  return {
    port: parsePort(env.PORT),
    host: env.HOST ?? '0.0.0.0',
    dataDir: path.resolve(env.DATA_DIR ?? 'data'),
    staticDir: path.resolve(env.STATIC_DIR ?? 'dist/public'),
    smtpUrl: smtpUrl === undefined || smtpUrl === '' ? null : smtpUrl,
    mailFrom: env.MAIL_FROM ?? 'Study Timer <no-reply@localhost>',
    allowConsoleMailer: env.NODE_ENV !== 'production',
    trustProxy: env.TRUST_PROXY === '1',
  };
}
