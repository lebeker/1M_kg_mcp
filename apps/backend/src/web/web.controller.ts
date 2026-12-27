import { searchRequest } from '../models/graph';
import { resolutionRequest } from '../models/widget';
import { BadRequestException, Body, Post, HttpCode, Controller, Get, Inject, NotFoundException, Param } from '@nestjs/common';
import { CALLER, Caller } from '../models/caller';
import { GraphOperations, LookupError } from '../operations/graph';

@Controller('api/graphs')
export class WebController {
  constructor(
    private readonly graph: GraphOperations,
    @Inject(CALLER) private readonly caller: Caller,
  ) {}

  @Post('search')
  @HttpCode(200)
  search(@Body() body: unknown) {
    const request = searchRequest.safeParse(body);
    if (!request.success) throw new BadRequestException(request.error.issues);
    return this.graph.search(this.caller, request.data);
  }

  @Post('resolve-inputs')
  @HttpCode(200)
  resolve(@Body() body: unknown) {
    const request = resolutionRequest.safeParse(body);
    if (!request.success) throw new BadRequestException(request.error.issues);
    return this.graph.resolveInputs(this.caller, request.data);
  }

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
