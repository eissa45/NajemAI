import { NextRequest } from 'next/server';
import { keyFrom, looksLikeKey } from '@/lib/connect/core';
import { serveMcp } from '@/lib/mcp/server';

export const runtime = 'nodejs';
export const maxDuration = 300;

type Context = { params: Promise<{ key: string }> };

/**
 * The same MCP server for apps that only take an address (Claude and ChatGPT custom connectors):
 * the key is the last part of the address, so the address must be kept like a password.
 */
async function handle(req: NextRequest, { params }: Context) {
  const { key } = await params;
  return serveMcp(req, looksLikeKey(key) ? key : keyFrom(req.headers));
}

export { handle as GET, handle as POST, handle as DELETE, handle as OPTIONS };
