import { Injectable } from '@nestjs/common';
import type { User } from '../models/user';
import type { DisplayRequest, WidgetDefinition } from '../models/widget';
import { Widgets } from '../storage/postgres/widgets';
import { bindInputs } from './binding';
import { GraphOperations, LookupError } from './graph';

@Injectable()
export class WidgetOperations {
  constructor(private readonly widgets: Widgets, private readonly graph: GraphOperations) {}

  async create(caller: User, data: WidgetDefinition) {
    return { widgetId: await this.widgets.create(caller.userId, data) };
  }

  async get(caller: User, widgetId: string) {
    const widget = await this.widgets.find(caller.userId, widgetId);
    if (!widget) throw new LookupError('Widget not found');
    return widget;
  }

  async update(caller: User, widgetId: string, data: WidgetDefinition) {
    await this.widgets.update(caller.userId, widgetId, data);
    return { widgetId };
  }

  async delete(caller: User, widgetId: string) {
    await this.widgets.delete(caller.userId, widgetId);
    return { widgetId };
  }

  async resolve(caller: User, request: DisplayRequest) {
    const { widgetId, inputs, dependencies, code } = await this.get(caller, request.widgetId);
    const props = await bindInputs(this.graph, caller, inputs, request);
    return { widgetId, props, dependencies, code };
  }
}
