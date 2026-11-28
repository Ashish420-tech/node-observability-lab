import express, { Request } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import pg from 'pg';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { z } from 'zod';
import { ApolloServer } from '@apollo/server';
import { expressMiddleware } from '@apollo/server/express4';
import { buildSubgraphSchema } from '@apollo/subgraph';
import { addResolversToSchema } from '@graphql-tools/schema';
import { gql } from 'graphql-tag';
import { trace } from '@opentelemetry/api';
import { startTelemetry, log, recordError } from '@node-observability/instrumentation';

startTelemetry('order-service');
const app = express();
const pool = new pg.Pool({ host: process.env.POSTGRES_HOST || 'postgres', port: Number(process.env.POSTGRES_PORT || 5432), database: process.env.POSTGRES_DB || 'observability', user: process.env.POSTGRES_USER || 'observability', password: process.env.POSTGRES_PASSWORD, max: 20, idleTimeoutMillis: 30000 });
const secret = process.env.JWT_SECRET || 'development-only-change-me';
app.use(helmet()); app.use(cors({ origin: process.env.CORS_ORIGIN?.split(',') || ['http://localhost:4000'] })); app.use(express.json({ limit: '100kb' })); app.use(rateLimit({ windowMs: 60_000, max: 200, standardHeaders: true, legacyHeaders: false }));
app.use((req, res, next) => { const id = String(req.headers['x-request-id'] || crypto.randomUUID()); (req as any).requestId = id; res.setHeader('x-request-id', id); next(); });
function userId(req: Request): string | null { const header = req.headers.authorization; if (!header?.startsWith('Bearer ')) return null; try { return (jwt.verify(header.slice(7), secret) as any).userId; } catch { return null; } }
app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'order-service' }));
app.get('/ready', async (_req, res) => { try { await pool.query('SELECT 1'); res.json({ status: 'ready' }); } catch { res.status(503).json({ status: 'not_ready' }); } });

const itemSchema = z.object({ productId: z.string().uuid(), quantity: z.number().int().positive().max(100) });
const createSchema = z.object({ items: z.array(itemSchema).min(1).max(50) });

app.post('/orders', async (req, res) => {
  const uid = userId(req); if (!uid) return res.status(401).json({ error: 'Unauthorized' });
  const parsed = createSchema.safeParse(req.body); if (!parsed.success) return res.status(400).json({ error: 'Invalid order', details: parsed.error.issues.map(i => i.path.join('.')) });
  const client = await pool.connect();
  try {
    await client.query('BEGIN'); let total = 0; const normalized: Array<{ productId: string; quantity: number; unitPrice: number }> = [];
    for (const item of parsed.data.items) {
      const r = await client.query('SELECT price,stock FROM products WHERE id=$1 FOR UPDATE', [item.productId]);
      if (!r.rows[0]) throw Object.assign(new Error('Product not found'), { status: 404 });
      if (r.rows[0].stock < item.quantity) throw Object.assign(new Error('Insufficient stock'), { status: 409 });
      const price = Number(r.rows[0].price); total += price * item.quantity; normalized.push({ productId: item.productId, quantity: item.quantity, unitPrice: price });
      await client.query('UPDATE products SET stock=stock-$1,updated_at=NOW() WHERE id=$2', [item.quantity, item.productId]);
    }
    const order = await client.query('INSERT INTO orders(user_id,status,total) VALUES($1,$2,$3) RETURNING *', [uid, 'pending', total]);
    for (const item of normalized) await client.query('INSERT INTO order_items(order_id,product_id,quantity,unit_price) VALUES($1,$2,$3,$4)', [order.rows[0].id, item.productId, item.quantity, item.unitPrice]);
    await client.query('COMMIT'); trace.getActiveSpan()?.setAttribute('order.operation', 'create');
    log({ level: 'INFO', service: 'order-service', environment: process.env.ENVIRONMENT || 'development', message: 'Order created', request_id: (req as any).requestId, order_id: order.rows[0].id, user_id: uid });
    res.status(201).json(order.rows[0]);
  } catch (error: any) { await client.query('ROLLBACK'); recordError(error, 'order create failed'); res.status(error.status || 500).json({ error: error.status ? error.message : 'Could not create order' }); }
  finally { client.release(); }
});
app.get('/orders', async (req, res) => { const uid = userId(req); if (!uid) return res.status(401).json({ error: 'Unauthorized' }); try { const r = await pool.query('SELECT * FROM orders WHERE user_id=$1 ORDER BY created_at DESC', [uid]); res.json({ items: r.rows }); } catch (error) { recordError(error, 'order list failed'); res.status(500).json({ error: 'Could not list orders' }); } });
app.get('/orders/:id', async (req, res) => { const uid = userId(req); if (!uid) return res.status(401).json({ error: 'Unauthorized' }); try { const r = await pool.query('SELECT * FROM orders WHERE id=$1 AND user_id=$2', [req.params.id, uid]); if (!r.rows[0]) return res.status(404).json({ error: 'Order not found' }); const items = await pool.query('SELECT product_id,quantity,unit_price FROM order_items WHERE order_id=$1', [req.params.id]); res.json({ ...r.rows[0], items: items.rows.map(i => ({ productId: i.product_id, quantity: i.quantity, unitPrice: Number(i.unit_price) })) }); } catch (error) { recordError(error, 'order lookup failed'); res.status(500).json({ error: 'Could not retrieve order' }); } });
app.put('/orders/:id/status', async (req, res) => { const uid = userId(req); if (!uid) return res.status(401).json({ error: 'Unauthorized' }); const parsed = z.enum(['pending', 'confirmed', 'shipped', 'delivered', 'cancelled']).safeParse(req.body.status); if (!parsed.success) return res.status(400).json({ error: 'Invalid status' }); try { const r = await pool.query('UPDATE orders SET status=$1,updated_at=NOW() WHERE id=$2 AND user_id=$3 RETURNING *', [parsed.data, req.params.id, uid]); if (!r.rows[0]) return res.status(404).json({ error: 'Order not found' }); res.json(r.rows[0]); } catch (error) { recordError(error, 'order status update failed'); res.status(500).json({ error: 'Could not update order' }); } });

const typeDefs = gql`extend schema @link(url:"https://specs.apollo.dev/federation/v2.3",import:["@key"])
type OrderItem { productId: ID!, quantity: Int!, unitPrice: Float! }
type Order { id: ID!, userId: ID!, status: String!, total: Float!, items: [OrderItem!]!, createdAt: String }
input OrderItemInput { productId: ID!, quantity: Int! }
type Mutation { createOrder(items:[OrderItemInput!]!): Order!, updateOrderStatus(id:ID!,status:String!): Order }
type Query { orders: [Order!]!, order(id:ID!): Order }`;

const resolvers = {
  Query: {
    orders: async (_: unknown, __: unknown, ctx: any) => { const uid = userId(ctx.req); if (!uid) throw new Error('Unauthorized'); const r = await pool.query('SELECT * FROM orders WHERE user_id=$1 ORDER BY created_at DESC', [uid]); return r.rows.map(o => ({ ...o, userId: o.user_id, items: [] })); },
    order: async (_: unknown, { id }: { id: string }, ctx: any) => { const uid = userId(ctx.req); if (!uid) throw new Error('Unauthorized'); const r = await pool.query('SELECT * FROM orders WHERE id=$1 AND user_id=$2', [id, uid]); if (!r.rows[0]) return null; const i = await pool.query('SELECT product_id,quantity,unit_price FROM order_items WHERE order_id=$1', [id]); return { ...r.rows[0], userId: r.rows[0].user_id, items: i.rows.map(x => ({ productId: x.product_id, quantity: x.quantity, unitPrice: Number(x.unit_price) })), createdAt: r.rows[0].created_at?.toISOString() }; }
  },
  Mutation: {
    createOrder: async (_: unknown, { items }: { items: Array<{ productId: string; quantity: number }> }, ctx: any) => {
      const uid = userId(ctx.req); if (!uid) throw new Error('Unauthorized'); const client = await pool.connect();
      try { await client.query('BEGIN'); let total = 0; const normalized: Array<{ productId: string; quantity: number; unitPrice: number }> = []; for (const item of items) { const r = await client.query('SELECT price,stock FROM products WHERE id=$1 FOR UPDATE', [item.productId]); if (!r.rows[0] || r.rows[0].stock < item.quantity) throw new Error('Product unavailable'); const price = Number(r.rows[0].price); total += price * item.quantity; normalized.push({ productId: item.productId, quantity: item.quantity, unitPrice: price }); await client.query('UPDATE products SET stock=stock-$1 WHERE id=$2', [item.quantity, item.productId]); } const o = await client.query('INSERT INTO orders(user_id,status,total) VALUES($1,$2,$3) RETURNING *', [uid, 'pending', total]); for (const item of normalized) await client.query('INSERT INTO order_items(order_id,product_id,quantity,unit_price) VALUES($1,$2,$3,$4)', [o.rows[0].id, item.productId, item.quantity, item.unitPrice]); await client.query('COMMIT'); return { ...o.rows[0], userId: uid, items: normalized, createdAt: o.rows[0].created_at?.toISOString() }; }
      catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
    },
    updateOrderStatus: async (_: unknown, args: any, ctx: any) => { const uid = userId(ctx.req); if (!uid) throw new Error('Unauthorized'); const r = await pool.query('UPDATE orders SET status=$1,updated_at=NOW() WHERE id=$2 AND user_id=$3 RETURNING *', [args.status, args.id, uid]); return r.rows[0] ? { ...r.rows[0], userId: uid, items: [] } : null; }
  }
};

async function start() { const subgraphSchema = buildSubgraphSchema(typeDefs); const schema = addResolversToSchema({ schema: subgraphSchema, resolvers }); const server = new ApolloServer({ schema }); await server.start(); app.use('/graphql', expressMiddleware(server, { context: async ({ req }) => ({ req }) })); app.listen(Number(process.env.PORT || 3104), '0.0.0.0', () => log({ level: 'INFO', service: 'order-service', environment: process.env.ENVIRONMENT || 'development', message: `Order service listening on ${process.env.PORT || 3104}` })); }
start().catch(error => { recordError(error, 'order startup failed'); process.exit(1); });
export { app, pool };
