import { Injectable } from '@nestjs/common';
import { Graph, validateGraph } from '../../models/graph';
import { Users } from '../postgres/users';
import { insertGraph, readGraph } from './graph';
import { updateGraph, deleteGraph } from './edit';

@Injectable()
export class Graphs {
  constructor(private readonly users: Users) {}

  async create(userId: string, input: Graph) {
    const graph = validateGraph(input);
    await this.users.require(userId);
    await insertGraph(userId, graph);
  }

  find = readGraph;
  update = updateGraph;
  delete = deleteGraph;
}
