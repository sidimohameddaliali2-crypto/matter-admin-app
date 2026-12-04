import readline from 'node:readline';
import { Writable } from 'node:stream';
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
export const envPath=fileURLToPath(new URL('./.env',import.meta.url));
export function loadEnvironment() { dotenv.config({path:envPath,quiet:true}); }
export async function secret(label) {
  if(!process.stdin.isTTY) throw new Error('Enter passwords in a private interactive terminal.');
  let muted=false;
  const output=new Writable({write(chunk,encoding,callback){if(!muted) process.stdout.write(chunk);callback();}});
  const rl=readline.createInterface({input:process.stdin,output,terminal:true});
  try {
    return await new Promise((resolve,reject)=>{
      rl.once('SIGINT',()=>reject(new Error('Cancelled.')));
      rl.once('close',()=>reject(new Error('Input closed.')));
      rl.question(label,answer=>{muted=false;process.stdout.write('\n');resolve(answer);});
      muted=true;
    });
  } finally { muted=false;rl.close(); }
}
