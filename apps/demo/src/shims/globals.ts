import { Buffer } from 'buffer';
const g = globalThis as Record<string, unknown>;
g.Buffer = Buffer;
g.process = { env: {}, argv: [], exit() {} };
