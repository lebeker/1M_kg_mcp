import { z } from 'zod';
import { graphDetails } from './graph';

export const graph = z.strictObject({ graphId: graphDetails.shape.graphId });
export const item = graph.extend({ id: z.uuid().lowercase() });
