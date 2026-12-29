import { z } from 'zod';

// Graph-local identifiers are also used in URL segments and DQL equality filters.
export const localId = z.string().regex(/^[\p{L}\p{N}_~:@+-][\p{L}\p{N}_.~:@+/-]{0,255}$/u);
