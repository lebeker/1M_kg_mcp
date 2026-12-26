import { Controller, Get, Inject, NotFoundException, Param } from '@nestjs/common';
import { CALLER, Caller } from '../models/caller';
import { GraphOperations, LookupError } from '../operations/graph';

@Controller('api/graphs')
export class WebController {
  constructor(
    private readonly graph: GraphOperations,
    @Inject(CALLER) private readonly caller: Caller,
  ) {}

  @Get(':graphId/nodes/:id')
  async lookup(@Param('graphId') graphId: string, @Param('id') id: string) {
    try {
      return await this.graph.getNode(this.caller, graphId, id);
    } catch (error) {
      if (error instanceof LookupError) throw new NotFoundException(error.message);
      throw error;
    }
  }
}
