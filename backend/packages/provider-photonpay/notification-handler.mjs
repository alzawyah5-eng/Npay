import {raw} from 'express';
import {pollingSettings} from './production.mjs';
import {PhotonPayError} from './protocol.mjs';
import {recordNotificationHint} from './reconciliation.mjs';

export function registerNotificationHandler(express, pool, env) {
  const config = pollingSettings(env).config;
  express.post('/v1/webhooks/photonpay',
    (_req,res,next) => {
      if (env.PHOTONPAY_PRODUCTION_WEBHOOK_HINTS_ENABLED !== 'true' || !config.publicKey) {
        return res.status(404).json({message:'Not found.'});
      }
      next();
    },
    raw({type:'application/json',limit:'64kb',inflate:false}),
    async (req,res) => {
      try {
        await recordNotificationHint(pool,config,req.body,req.headers);
        res.status(200).json({roger:true});
      } catch (error) {
        res.status(error instanceof PhotonPayError ? 401 : 503).json({roger:false});
      }
    });
}
