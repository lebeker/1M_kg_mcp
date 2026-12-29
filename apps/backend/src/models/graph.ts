import { properties } from './properties';
import { z } from 'zod';
import { records, checkRecords } from './records';

export const graphDetails = z.strictObject({
  graphId: z.uuid().lowercase(),
  title: z.string().min(1),
  description: z.string(),
  properties,
});
export type GraphDetails = z.infer<typeof graphDetails>;

const graph = graphDetails.extend(records.shape);
export type Graph = z.infer<typeof graph>;

export function validateGraph(input: Graph) {
  const data = graph.parse(input);
  checkRecords(data);
  return data;
}
