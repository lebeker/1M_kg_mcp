import { Injectable } from '@nestjs/common';
import { Graph, validateGraph } from '../../models/graph';
import { append } from './batch';
import { Users } from '../postgres/users';
import { insertGraph, listGraphs, overview, readGraph } from './graph';
import { neighborhood } from './neighborhood';
import { updateGraph, deleteGraph } from './edit';

@Injectable()
export class Graphs {
  constructor(private readonly users: Users) {}

  async create(userId: string, input: Graph) {
    const graph = validateGraph(input);
    await this.users.require(userId);
    await insertGraph(userId, graph);
  }

  list = listGraphs;
  overview = overview;
  neighborhood = neighborhood;
  append = append;
  find = readGraph;
  update = updateGraph;
  delete = deleteGraph;
}
