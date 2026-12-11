import { NextRequest } from 'next/server';
import { keyFrom } from '@/lib/connect/core';
import { serveMcp } from '@/lib/mcp/server';

export const runtime = 'nodejs';
export const maxDuration = 300;

/** Najem's MCP server; the key comes in `Authorization: Bearer nj_…`. */
const handle = (req: NextRequest) => serveMcp(req, keyFrom(req.headers));

export { handle as GET, handle as POST, handle as DELETE, handle as OPTIONS };
