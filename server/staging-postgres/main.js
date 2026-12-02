import { loadEnvironment } from './cli.js';
import http from 'node:http';
import { Server } from 'socket.io';
import { stagingConfig } from './config.js';
import { createPool,assertDatabase,verifySchema } from './database.js';
import { createPostgresStagingApp } from './app.js';
loadEnvironment();
let pool,server,io;
try {
  const config=stagingConfig();pool=createPool(config);
  await assertDatabase(pool,'matter_staging_app');await verifySchema(pool);
  const runtime=createPostgresStagingApp({pool,config,onDelivery:(id,delivery)=>{
    // Recheck sessions before sending data to sockets that may outlive a password change.
    void (async()=>{
      // A retried action returns its original receipt; realtime must use current assignment/state.
      const current=await runtime.store.delivery(delivery._id,{role:'admin'});
      if(current.driver_id!==id) return;
      const currentDelivery=await runtime.store.deliveryView(current);
      const user=(await pool.query('SELECT active,session_version FROM driver_staging_users WHERE id=$1',[id])).rows[0];
      const sockets=await io?.in('driver:'+id).fetchSockets() || [];
      for(const socket of sockets) {
        if(!user?.active || socket.data.sessionVersion!==user.session_version) socket.disconnect(true);
        else socket.emit('delivery:updated',currentDelivery);
      }
    })().catch(()=>console.error('Staging realtime update unavailable; refresh delivery state.'));
  }});
  server=http.createServer(runtime.app);server.requestTimeout=30000;server.headersTimeout=15000;
  server.maxConnections=64;
  io=new Server(server,{cors:{origin:config.origin,credentials:true},maxHttpBufferSize:65536});
  io.use(runtime.authenticateSocket);io.on('connection',socket=>socket.join('driver:'+socket.data.user._id));
  server.listen(config.port,'127.0.0.1',()=>console.log(`PostgreSQL driver staging listening on 127.0.0.1:${config.port}; jobs and external integrations disabled.`));
  server.on('error',error=>{console.error('Staging listener failed:',error.code);process.exitCode=1;void pool.end();});
}catch(error){console.error('Staging startup refused:',error.code||error.message);await pool?.end();process.exitCode=1;}
for(const signal of ['SIGTERM','SIGINT']) process.once(signal,()=>{
  const deadline=setTimeout(()=>process.exit(1),10000);deadline.unref();
  if(!server) return void pool?.end();
  io?.close();server.close(async()=>{await pool?.end();clearTimeout(deadline);});
});
