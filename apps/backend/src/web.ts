import { Controller, Get, Inject, Module, NotFoundException, Param } from '@nestjs/common';
import { Caller, GraphModule, GraphOperations, LookupError } from './graph';

@Controller('api/graphs')
class WebController {
  constructor(
    private readonly graph: GraphOperations,
    @Inject('Caller') private readonly caller: Caller,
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

@Module({ imports: [GraphModule], controllers: [WebController] })
export class WebModule {}
