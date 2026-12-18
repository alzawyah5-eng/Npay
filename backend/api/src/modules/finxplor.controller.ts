import {Body,Controller,Get,Header,HttpCode,ForbiddenException,Inject,Param,Post,Query,Req} from '@nestjs/common';
import type {Request} from 'express';
import type {Pool} from 'pg';
import {authenticatedAccount,dashboardOrigin} from './accounts.controller.js';
import {FinxplorService} from './finxplor.service.js';

@Controller('v1/mobile/finxplor')
export class AgentFinxplorController {
  constructor(@Inject('NPAY_ACCOUNT_POOL') private readonly pool:Pool,private readonly transfers:FinxplorService) {}
  @Get('routes')
  async routes(@Req() req:Request) {
    await authenticatedAccount(this.pool,req,'agent');
    return {environment:'sandbox',...await this.transfers.routes()};
  }
  @Get('pricing')
  async pricing(@Req() req:Request,@Query('baseCurrency') baseCurrency?:string) {
    const actor=await authenticatedAccount(this.pool,req,'agent');
    return this.transfers.pricing(actor.id,false,baseCurrency);
  }
  @Post('estimates') @HttpCode(200)
  async estimate(@Req() req:Request,@Body() body:unknown) {
    const agent=await authenticatedAccount(this.pool,req,'agent');
    return this.transfers.estimate(agent.id,body);
  }
  @Post('drafts') @HttpCode(200)
  async create(@Req() req:Request,@Body() body:unknown) {
    const agent=await authenticatedAccount(this.pool,req,'agent');
    return this.transfers.create(agent.id,req.get('Idempotency-Key'),body);
  }
  @Get('drafts')
  async history(@Req() req:Request,@Query('currency') currency?:string,@Query('customerId') customerId?:string) {
    const agent=await authenticatedAccount(this.pool,req,'agent');
    return {drafts:await this.transfers.list(agent.id,currency,false,customerId)};
  }
  @Post('delivery-requests') @HttpCode(200)
  async requestReview(@Req() req:Request,@Body() body:Record<string,unknown>) {
    const actor=await authenticatedAccount(this.pool,req,'agent');
    const {recipient,...draft}=body??{};
    return this.transfers.create(actor.id,req.get('Idempotency-Key'),draft,recipient??null);
  }
  @Post('simulation-quotes') @HttpCode(200)
  async simulationQuote(@Req() req:Request,@Body() body:Record<string,unknown>){
    const actor=await authenticatedAccount(this.pool,req,'agent');
    const {recipient,...draft}=body??{};
    return this.transfers.create(actor.id,req.get('Idempotency-Key'),draft,recipient??null,true);
  }
  @Get('simulation-quotes/:id') @Header('Cache-Control','no-store')
  async simulationDetails(@Req() req:Request,@Param('id') id:string){
    const actor=await authenticatedAccount(this.pool,req,'agent');
    return this.transfers.simulationDetails(id,actor.id);
  }
  @Post('simulation-quotes/:id/steps') @HttpCode(200)
  async simulationStep(@Req() req:Request,@Param('id') id:string,@Body() body:unknown){
    const actor=await authenticatedAccount(this.pool,req,'agent');
    return this.transfers.simulationStep(id,actor.id,body);
  }
  @Get('customers/:id/recipients') @Header('Cache-Control','no-store')
  async recipients(@Req() req:Request,@Param('id') id:string,@Query('optionId') option?:string,@Query('editId') editId?:string) {
    const actor=await authenticatedAccount(this.pool,req,'agent');
    return {customerId:id.toLowerCase(),optionId:option,items:await this.transfers.savedRecipients(actor.id,id,option,editId)};
  }
  @Post('customers/:id/recipients') @HttpCode(200)
  async saveRecipient(@Req() req:Request,@Param('id') id:string,@Body() body:unknown) {
    const actor=await authenticatedAccount(this.pool,req,'agent');
    return this.transfers.saveRecipient(actor.id,id,req.get('Idempotency-Key'),body);
  }
  @Get('customers/:id/recipients/:recipientId/edit') @Header('Cache-Control','private, no-store')
  async recipientForEdit(@Req() req:Request,@Param('id') id:string,@Param('recipientId') recipientId:string,@Query('optionId') option?:string) {
    const actor=await authenticatedAccount(this.pool,req,'agent');
    return this.transfers.recipientForEdit(actor.id,id,recipientId,option);
  }
  @Get('drafts/:id')
  async status(@Req() req:Request,@Param('id') id:string) {
    const agent=await authenticatedAccount(this.pool,req,'agent');
    return this.transfers.find(id,agent.id);
  }
  @Post('drafts/:id/submit') @HttpCode(200)
  async submit(@Req() req:Request,@Param('id') id:string,@Body() body:unknown) {
    const agent=await authenticatedAccount(this.pool,req,'agent');
    return this.transfers.submit(id,agent.id,body,req.get('Idempotency-Key'));
  }
  @Get('drafts/:id/readiness')
  async readiness(@Req() req:Request,@Param('id') id:string) {
    const agent=await authenticatedAccount(this.pool,req,'agent');
    return this.transfers.readiness(id,agent.id);
  }
}

@Controller('v1/admin/finxplor/pricing')
export class AdminRateController {
  constructor(@Inject('NPAY_ACCOUNT_POOL') private readonly pool:Pool,private readonly transfers:FinxplorService) {}
  @Get()
  async prices(@Req() req:Request){
    const actor=await authenticatedAccount(this.pool,req,'admin');
    return this.transfers.pricing(actor.id,true);
  }
  @Post() @HttpCode(200)
  async publish(@Req() req:Request,@Body() body:unknown){
    const actor=await authenticatedAccount(this.pool,req,'admin');
    if(!req.is('application/json')||!dashboardOrigin(req))
      throw new ForbiddenException('Use the registered Npay dashboard origin.');
    return this.transfers.publish(actor.id,body);
  }
}

@Controller('v1/admin/finxplor/drafts')
export class AdminFinxplorController {
  constructor(@Inject('NPAY_ACCOUNT_POOL') private readonly pool:Pool,private readonly transfers:FinxplorService) {}
  @Get('customers/:customer/recipients') @Header('Cache-Control','private, no-store')
  async savedRecipients(@Req() req:Request,@Param('customer') customer:string) {
    const admin=await authenticatedAccount(this.pool,req,'admin');
    return {items:await this.transfers.adminSavedRecipients(admin.id,customer)};
  }
  @Get('monitoring')
  async monitoring(@Req() req:Request){
    const admin=await authenticatedAccount(this.pool,req,'admin');
    return this.transfers.monitoring(admin.id);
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
  @Get(':id/recipient') @Header('Cache-Control','no-store')
  async recipient(@Req() req:Request,@Param('id') id:string) {
    const admin=await authenticatedAccount(this.pool,req,'admin');
    return this.transfers.recipientSummary(id,admin.id);
  }
  @Get(':id/trial')
  async trial(@Req() req:Request,@Param('id') id:string){
    const admin=await authenticatedAccount(this.pool,req,'admin');
    return this.transfers.trialStatus(id,admin.id);
  }
  @Get(':id/binding')
  async binding(@Req() req:Request,@Param('id') id:string){
    const admin=await authenticatedAccount(this.pool,req,'admin');
    return this.transfers.trialBinding(id,admin.id);
  }
  @Post(':id/trial') @HttpCode(200)
  async decide(@Req() req:Request,@Param('id') id:string,@Body() body:unknown){
    const admin=await authenticatedAccount(this.pool,req,'admin');
    return this.transfers.trialDecision(id,admin.id,body);
  }
}
