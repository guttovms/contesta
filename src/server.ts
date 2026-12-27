import Stripe from 'stripe';
import { type Db, openDb } from './db/index.ts';
import type { Llm } from './llm/index.ts';
import { connectLlm, readSettings, type Settings } from './settings.ts';

export type Server = { settings: Settings; db: Db; stripe: Stripe; llm: Llm };

let server: Server | undefined;

export function getServer(): Server {
  if (!server) {
    const settings = readSettings(process.env);
    server = { settings, db: openDb(), stripe: new Stripe(settings.STRIPE_SECRET_KEY), llm: connectLlm(settings) };
  }
  return server;
}
