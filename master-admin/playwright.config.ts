import {defineConfig} from '@playwright/test';
export default defineConfig({testDir:'./tests',fullyParallel:false,workers:1,timeout:120000,expect:{timeout:15000},use:{baseURL:'http://localhost:3000',headless:true},reporter:'list'});
