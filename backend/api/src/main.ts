try{await (await import('./account-main.js')).start();}
catch(e){
  const error=e as Error & {code?:string};
  console.error(error.code?'Npay startup failed ('+error.code+').':error.message);
  process.exitCode=1;process.exit(1);
}
export {};
