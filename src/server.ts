import Stripe from 'stripe';
import { type Db, openDb } from './db/index.ts';
import type { FindOrder } from './disputes.ts';
import type { Llm } from './llm/index.ts';
import { connectLlm, readSettings, type Settings } from './settings.ts';
import { stripeOrders } from './stripe/webhook.ts';

export type Server = { settings: Settings; db: Db; stripe: Stripe; llm: Llm; findOrder: FindOrder };

let server: Server | undefined;

export function getServer(): Server {
  if (!server) {
    const settings = readSettings(process.env);
    const stripe = new Stripe(settings.STRIPE_SECRET_KEY);
    server = { settings, db: openDb(), stripe, llm: connectLlm(settings), findOrder: stripeOrders(stripe) };
  }
  return server;
}
