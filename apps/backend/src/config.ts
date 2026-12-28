import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Caller } from './models/caller';

const envFile = join(__dirname, '../../../.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

export const { version }: { version: string } = require('../package.json');
export const HOST = '127.0.0.1';
export const PORT = 41731;
export const MCP_PATH = '/mcp';
export const MCP_SERVER = { name: 'kg-mcp', version };
export const MCP_HOST_ORIGIN = process.env.MCP_HOST_ORIGIN ?? 'http://localhost:8080';
export const WEB_ORIGIN = `http://${HOST}:5186`;
export const ALLOWED_ORIGINS = [MCP_HOST_ORIGIN, WEB_ORIGIN];
export const REACT_VERSION = '19.2.0';
export const MODULE_ORIGIN = 'https://esm.sh';

export const localCaller: Caller = { userId: '51289946-0d8c-41d4-8aa1-274ffb791f13' };
export const database = () => ({
  host: '127.0.0.1', port: Number(process.env.KG_PG_PORT ?? 45432),
  user: 'kg', password: process.env.KG_PASSWORD ?? 'local-kg', database: 'kg',
  connectionTimeoutMillis: 5000,
});
export const dgraph = () => 'http://127.0.0.1:' + (process.env.KG_DGRAPH_PORT ?? 48080);
