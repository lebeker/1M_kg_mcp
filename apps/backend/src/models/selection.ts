import { z } from 'zod';
import { graphDetails } from './graph';
import { localId } from './local-id';

export const graph = z.strictObject({ graphId: graphDetails.shape.graphId });
export const item = graph.extend({ id: localId });
