import type { Caller } from './models/caller';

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

export const demoCaller: Caller = {
  userId: 'demo-reader',
  grants: [
    { graphId: 'biology', permission: 'read' },
    { graphId: 'materials', permission: 'read' },
  ],
};
