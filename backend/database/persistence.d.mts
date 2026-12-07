import type {Pool,PoolClient} from 'pg';
export type Uuid = string;
export type MinorUnits = `${bigint}`;
export type DbRole = 'api'|'worker'|'auditor'|'reconciler'|'migrator';
export interface Posting {journal_id:Uuid; balance_minor:MinorUnits}
interface FinancialCommands {
  postAllocation: [[allocationId:Uuid,key:string],Posting];
  reserveTransfer: [[transferId:Uuid,key:string],Posting];
  transitionTransfer: [[transferId:Uuid,expectedVersion:number,evidenceId:Uuid],{status:string}];
  settleTransfer: [[transferId:Uuid,evidenceId:Uuid],{journal_id:Uuid}];
  releaseReservation: [[transferId:Uuid,evidenceId:Uuid],{journal_id:Uuid}];
  postVerifiedRefund: [[adjustmentId:Uuid,key:string],Posting];
}
export class Persistence {
  constructor(role:DbRole,env?:NodeJS.ProcessEnv);
  pool:Pool;
  ready():Promise<void>;
  authenticated<T>(tokenDigest:Buffer,work:(connection:PoolClient)=>Promise<T>,allowLocalOperator?:boolean):Promise<T>;
  close():Promise<void>;
  transaction<T>(principal:Uuid,work:(connection:PoolClient)=>Promise<T>):Promise<T>;
}
export const commands:Readonly<Record<keyof FinancialCommands,string>>;
export function executeCommand<K extends keyof FinancialCommands>(db:Persistence,actor:Uuid,command:K,args:FinancialCommands[K][0]):Promise<FinancialCommands[K][1]>;
