import { Controller, Get, NotFoundException, Param } from '@nestjs/common';
import { User } from '../models/user';
import { GraphOperations, LookupError } from '../operations/graph';

@Controller('api/graphs')
export class WebController {
  constructor(
    private readonly graph: GraphOperations,
    private readonly caller: User,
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
