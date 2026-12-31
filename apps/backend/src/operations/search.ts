import { Injectable } from '@nestjs/common';
import { searchRequest } from '../models/search';
import { SearchIndex } from '../storage/dgraph/search';
import { operation } from './operation';

@Injectable()
export class SearchOperations {
  constructor(private readonly index: SearchIndex) {}

  readonly operations = {
    search: operation(searchRequest,
      'Find graphs, nodes or fragments (two nodes and their relationship) by topic. ' +
      'Filter by graphId, category or exact node kind at either endpoint. Pass nextOffset as offset until null.',
      true, (caller, input) => this.index.search(caller.userId, input)),
  };
}
