import { Injectable } from '@nestjs/common';
import { EdgeOperations } from './edge';
import { GraphOperations } from './graph';
import { NodeOperations } from './node';
import { SearchOperations } from './search';
import { TemplateOperations } from './templates';
import { WidgetOperations } from './widgets';

@Injectable()
export class OperationRegistry {
  readonly entries;

  constructor(graphs: GraphOperations, nodes: NodeOperations, edges: EdgeOperations,
    widgets: WidgetOperations, search: SearchOperations, templates: TemplateOperations) {
    this.entries = { ...graphs.operations, ...nodes.operations, ...edges.operations,
      ...widgets.operations, ...search.operations, ...templates.operations };
  }
}
