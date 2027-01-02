import { Controller, Get, Header, HttpException, Param, Query } from '@nestjs/common';
import { launch } from '../models/template';
import { User } from '../models/user';
import { failure } from '../operations/errors';
import { TemplateOperations } from '../operations/templates';
import { page } from './page';

@Controller('apps/:templateId')
export class LaunchController {
  constructor(private readonly templates: TemplateOperations, private readonly caller: User) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @Header('Content-Security-Policy', "frame-ancestors 'none'")
  async open(@Param('templateId') templateId: string, @Query('graphId') graphId: string) {
    try {
      const request = launch.parse({ templateId, graphId });
      await this.templates.prepare(this.caller, request);
      return page(request);
    } catch (error) {
      this.fail(error);
    }
  }

  @Get('data')
  @Header('Cache-Control', 'no-store')
  async data(@Param('templateId') templateId: string, @Query('graphId') graphId: string) {
    try {
      return await this.templates.load(this.caller, launch.parse({ templateId, graphId }));
    } catch (error) {
      this.fail(error);
    }
  }

  private fail(error: unknown): never {
    const result = failure(error);
    throw new HttpException(result, result.status);
  }
}
