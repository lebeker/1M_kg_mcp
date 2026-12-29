import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { REACT_VERSION } from '../config';
import type { User } from '../models/user';
import { definition, type DisplayRequest, type WidgetDefinition } from '../models/widget';
import { Widgets } from '../storage/postgres/widgets';
import { bindInputs } from './binding';
import { LookupError } from './errors';
import { NodeOperations } from './node';
import { operation } from './operation';

const widget = z.strictObject({ widgetId: z.uuid().lowercase() });

@Injectable()
export class WidgetOperations {
  constructor(private readonly widgets: Widgets, private readonly lookup: NodeOperations) {}

  readonly operations = {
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
    const props = await bindInputs(this.lookup, caller, inputs, request);
    return { widgetId, props, dependencies, code };
  }
}
