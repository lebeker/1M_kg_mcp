import { Body, Controller, Delete, Get, HttpException, Param, Post, Put, Query } from '@nestjs/common';
import { User } from '../models/user';
import { OperationRegistry } from '../operations/registry';
import { failure } from '../operations/errors';

type Catalog = OperationRegistry['entries'];
type BodyData = Record<string, unknown>;

@Controller('api')
export class WebController {
  constructor(private readonly registry: OperationRegistry, private readonly caller: User) {}

  private async run(name: keyof Catalog, input: unknown) {
    try {
      return await this.registry.entries[name].execute(this.caller, input);
    } catch (error) {
      const result = failure(error);
      throw new HttpException(result, result.status);
    }
  }

  @Get('search')
  search(@Query() query: Record<string, string>) {
    const number = (value: string) => typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
    return this.run('search', { ...query, offset: number(query.offset), pageSize: number(query.pageSize) });
  }

  @Get('graphs')
  list() { return this.run('listGraphs', {}); }

  @Post('graphs')
  create(@Body() body: BodyData) { return this.run('createGraph', body); }

  @Post('graphs/import')
  import(@Body() document: unknown) { return this.run('importGraph', { document }); }

  @Get('graphs/:graphId/export')
  export(@Param() params: BodyData) { return this.run('exportGraph', params); }

  @Get('graphs/:graphId/overview')
  overview(@Param() params: BodyData, @Query('offset') offset?: string) {
    return this.run('getGraphOverview', { ...params, offset: typeof offset === 'string' && /^\d+$/.test(offset) ? Number(offset) : offset });
  }

  @Get('graphs/:graphId')
  graph(@Param() params: BodyData) { return this.run('getGraph', params); }

  @Put('graphs/:graphId')
  update(@Param() params: BodyData, @Body() body: BodyData) {
    return this.run('updateGraph', { ...body, ...params });
  }

  @Delete('graphs/:graphId')
  delete(@Param() params: BodyData) { return this.run('deleteGraph', params); }

  @Post('graphs/:graphId/batch')
  batch(@Param() params: BodyData, @Body() body: BodyData) {
    return this.run('addBatch', { ...body, ...params });
  }

  @Get('graphs/:graphId/nodes/:id')
  node(@Param() params: BodyData) { return this.run('getNode', params); }

  @Get('graphs/:graphId/nodes/:id/neighborhood')
  neighborhood(@Param() params: BodyData, @Query() query: Record<string, string>) {
    const numeric = (value: string) => typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
    return this.run('getNeighborhood', { ...query, ...params,
      depth: numeric(query.depth), pageSize: numeric(query.pageSize) });
  }

  @Post('graphs/:graphId/nodes')
  addNode(@Param() params: BodyData, @Body() node: unknown) {
    return this.run('createNode', { ...params, node });
  }

  @Put('graphs/:graphId/nodes/:id')
  updateNode(@Param('graphId') graphId: string, @Param('id') nodeId: string, @Body() body: BodyData) {
    return this.run('updateNode', { graphId, node: { ...body, nodeId } });
  }

  @Delete('graphs/:graphId/nodes/:id')
  deleteNode(@Param() params: BodyData) { return this.run('deleteNode', params); }

  @Get('graphs/:graphId/edges/:id')
  edge(@Param() params: BodyData) { return this.run('getEdge', params); }

  @Post('graphs/:graphId/edges')
  addEdge(@Param() params: BodyData, @Body() edge: unknown) {
    return this.run('createEdge', { ...params, edge });
  }

  @Put('graphs/:graphId/edges/:id')
  updateEdge(@Param('graphId') graphId: string, @Param('id') edgeId: string, @Body() body: BodyData) {
    return this.run('updateEdge', { graphId, edge: { ...body, edgeId } });
  }

  @Delete('graphs/:graphId/edges/:id')
  deleteEdge(@Param() params: BodyData) { return this.run('deleteEdge', params); }

  @Get('widgets')
  widgets(@Query() query: Record<string, string>) {
    return this.run('listWidgets', { ...query,
      nodeIds: typeof query.nodeIds === 'string' ? query.nodeIds.split(',') : query.nodeIds });
  }

  @Post('widgets')
  createWidget(@Body() body: unknown) { return this.run('createWidget', body); }

  @Get('widgets/:widgetId')
  widget(@Param() params: BodyData) { return this.run('getWidget', params); }

  @Put('widgets/:widgetId')
  updateWidget(@Param() params: BodyData, @Body() definition: unknown) {
    return this.run('updateWidget', { ...params, definition });
  }

  @Delete('widgets/:widgetId')
  deleteWidget(@Param() params: BodyData) { return this.run('deleteWidget', params); }
}
