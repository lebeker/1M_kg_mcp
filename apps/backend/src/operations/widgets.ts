import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { REACT_VERSION } from '../config';
import type { User } from '../models/user';
import { catalog, definition, type DisplayRequest, type WidgetDefinition } from '../models/widget';
import { Widgets } from '../storage/postgres/widgets';
import { InputResolver } from './binding';
import { LookupError } from './errors';
import { operation } from './operation';

const widget = z.strictObject({ widgetId: z.uuid().lowercase() });

@Injectable()
export class WidgetOperations {
  constructor(private readonly widgets: Widgets, private readonly resolver: InputResolver) {}

  readonly operations = {
    listWidgets: operation(catalog, 'List private widget interfaces and browser dependencies. Filter by graphId for a graph selection or include nodeIds for a node or fragment.', true,
      async (caller, selection) => {
        const compatible = await this.resolver.compatible(caller, selection);
        return { widgets: (await this.widgets.list(caller.userId)).filter(compatible) };
      }),
    createWidget: operation(definition, `Register a private React ${REACT_VERSION} ES module with a default component export.`, false,
      (caller, data) => this.create(caller, data)),
    getWidget: operation(widget, 'Inspect a private widget by ID.', true, (caller, { widgetId }) => this.get(caller, widgetId)),
    updateWidget: operation(widget.extend({ definition }), 'Replace a private widget.', false,
      (caller, { widgetId, definition }) => this.update(caller, widgetId, definition)),
    deleteWidget: operation(widget, 'Delete a private widget.', false, (caller, { widgetId }) => this.delete(caller, widgetId)),
  };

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
    const props = await this.resolver.bind(caller, inputs, request);
    return { widgetId, props, dependencies, code };
  }
}
