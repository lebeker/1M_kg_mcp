import { Injectable } from '@nestjs/common';
import type { Caller } from '../models/caller';
import type { DisplayRequest, WidgetDefinition } from '../models/widget';
import { Storage } from '../storage/storage';
import { bindInputs } from './binding';
import { GraphOperations, LookupError } from './graph';

@Injectable()
export class WidgetOperations {
  constructor(private readonly store: Storage, private readonly graph: GraphOperations) {}

  async create(caller: Caller, data: WidgetDefinition) {
    return { widgetId: await this.store.createWidget(caller.userId, data) };
  }

  async get(caller: Caller, widgetId: string) {
    const widget = await this.store.findWidget(caller.userId, widgetId);
    if (!widget) throw new LookupError('Widget not found');
    return widget;
  }

  async resolve(caller: Caller, request: DisplayRequest) {
    const { widgetId, inputs, dependencies, code } = await this.get(caller, request.widgetId);
    const props = await bindInputs(this.graph, caller, inputs, request);
    return { widgetId, props, dependencies, code };
  }
}
