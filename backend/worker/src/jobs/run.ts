import { Repository } from '../../../database/repository.mjs';
import { Domain } from '../../../packages/domain/index.mjs';
export async function runJobs(repository:Repository) {return repository.transaction((d:Domain)=>d.workerTick());}
