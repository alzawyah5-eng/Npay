import {Body,Controller,Get,HttpCode,Inject,Param,Post,Query,Req} from '@nestjs/common';
import type {Request} from 'express';
import type {Pool} from 'pg';
import {authenticatedAccount} from './accounts.controller.js';
import {FinxplorService} from './finxplor.service.js';

@Controller('v1/mobile/finxplor')
export class AgentFinxplorController {
  constructor(@Inject('NPAY_ACCOUNT_POOL') private readonly pool:Pool,private readonly transfers:FinxplorService) {}
  @Get('routes')
  async routes(@Req() req:Request) {
    await authenticatedAccount(this.pool,req,'agent');
    return {environment:'sandbox',...await this.transfers.routes()};
  }
  @Post('estimates') @HttpCode(200)
  async estimate(@Req() req:Request,@Body() body:unknown) {
    await authenticatedAccount(this.pool,req,'agent');
    return this.transfers.estimate(body);
  }
  @Post('drafts') @HttpCode(200)
  async create(@Req() req:Request,@Body() body:unknown) {
    const agent=await authenticatedAccount(this.pool,req,'agent');
    return this.transfers.create(agent.id,req.get('Idempotency-Key'),body);
  }
  @Get('drafts')
  async history(@Req() req:Request,@Query('currency') currency?:string) {
    const agent=await authenticatedAccount(this.pool,req,'agent');
    return {drafts:await this.transfers.list(agent.id,currency)};
  }
  @Get('drafts/:id')
  async status(@Req() req:Request,@Param('id') id:string) {
    const agent=await authenticatedAccount(this.pool,req,'agent');
    return this.transfers.find(id,agent.id);
  }
  @Post('drafts/:id/submit')
  async submit(@Req() req:Request,@Param('id') id:string) {
    const agent=await authenticatedAccount(this.pool,req,'agent');
    return this.transfers.submit(id,agent.id);
  }
  @Get('drafts/:id/readiness')
  async readiness(@Req() req:Request,@Param('id') id:string) {
    const agent=await authenticatedAccount(this.pool,req,'agent');
    return this.transfers.readiness(id,agent.id);
  }
}

@Controller('v1/admin/finxplor/drafts')
export class AdminFinxplorController {
  constructor(@Inject('NPAY_ACCOUNT_POOL') private readonly pool:Pool,private readonly transfers:FinxplorService) {}
  @Get('monitoring')
  async monitoring(@Req() req:Request){
    await authenticatedAccount(this.pool,req,'admin');
    return this.transfers.monitoring();
  }
  @Get()
  async list(@Req() req:Request) {
    const admin=await authenticatedAccount(this.pool,req,'admin');
    return {drafts:await this.transfers.list(admin.id,undefined,true)};
  }
  @Post(':id/review') @HttpCode(200)
  async review(@Req() req:Request,@Param('id') id:string,@Body() body:unknown) {
    const admin=await authenticatedAccount(this.pool,req,'admin');
    return this.transfers.review(id,admin.id,body);
  }
}
