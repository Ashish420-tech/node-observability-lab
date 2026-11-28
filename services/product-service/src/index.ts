import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import pg from 'pg';
import crypto from 'node:crypto';
import { z } from 'zod';
import { ApolloServer } from '@apollo/server';
import { expressMiddleware } from '@apollo/server/express4';
import { buildSubgraphSchema } from '@apollo/subgraph';
import { gql } from 'graphql-tag';
import { trace } from '@opentelemetry/api';
import { startTelemetry, log, recordError } from '@node-observability/instrumentation';
import { addResolversToSchema } from '@graphql-tools/schema';

startTelemetry('product-service');
const app = express();
const pool = new pg.Pool({
  host: process.env.POSTGRES_HOST || 'postgres', port: Number(process.env.POSTGRES_PORT || 5432),
  database: process.env.POSTGRES_DB || 'observability', user: process.env.POSTGRES_USER || 'observability',
  password: process.env.POSTGRES_PASSWORD, max: 20, idleTimeoutMillis: 30000
});
app.use(helmet());
app.use(cors({ origin: process.env.CORS_ORIGIN?.split(',') || ['http://localhost:4000'] }));
app.use(express.json({ limit: '100kb' }));
app.use(rateLimit({ windowMs: 60_000, max: 300, standardHeaders: true, legacyHeaders: false }));
app.use((req, res, next) => { const id = String(req.headers['x-request-id'] || crypto.randomUUID()); (req as any).requestId = id; res.setHeader('x-request-id', id); next(); });

const productSchema = z.object({
  name: z.string().trim().min(1).max(200), description: z.string().trim().max(2000).optional(),
  price: z.number().nonnegative(), stock: z.number().int().nonnegative()
});

app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'product-service' }));
app.get('/ready', async (_req, res) => { try { await pool.query('SELECT 1'); res.json({ status: 'ready' }); } catch { res.status(503).json({ status: 'not_ready' }); } });

app.get('/products', async (req, res) => {
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));
  const search = String(req.query.search || '').trim();
  const offset = (page - 1) * limit;
  try {
    const result = search
      ? await pool.query('SELECT * FROM products WHERE name ILIKE $1 ORDER BY created_at DESC LIMIT $2 OFFSET $3', [`%${search}%`, limit, offset])
      : await pool.query('SELECT * FROM products ORDER BY created_at DESC LIMIT $1 OFFSET $2', [limit, offset]);
    const count = await pool.query(search ? 'SELECT COUNT(*) FROM products WHERE name ILIKE $1' : 'SELECT COUNT(*) FROM products', search ? [`%${search}%`] : []);
    res.json({ items: result.rows, page, limit, total: Number(count.rows[0].count) });
  } catch (error) { recordError(error, 'product list failed'); res.status(500).json({ error: 'Could not list products' }); }
});
app.get('/products/:id', async (req, res) => {
  try { const result = await pool.query('SELECT * FROM products WHERE id=$1', [req.params.id]); if (!result.rows[0]) return res.status(404).json({ error: 'Product not found' }); res.json(result.rows[0]); }
  catch (error) { recordError(error, 'product lookup failed'); res.status(500).json({ error: 'Could not retrieve product' }); }
});
app.post('/products', async (req, res) => {
  const parsed = productSchema.safeParse(req.body); if (!parsed.success) return res.status(400).json({ error: 'Invalid product', details: parsed.error.issues.map(i => i.path.join('.')) });
  try { const r = await pool.query('INSERT INTO products(name,description,price,stock) VALUES($1,$2,$3,$4) RETURNING *', [parsed.data.name, parsed.data.description || null, parsed.data.price, parsed.data.stock]); trace.getActiveSpan()?.setAttribute('product.operation', 'create'); log({ level: 'INFO', service: 'product-service', environment: process.env.ENVIRONMENT || 'development', message: 'Product created', request_id: (req as any).requestId, product_id: r.rows[0].id }); res.status(201).json(r.rows[0]); }
  catch (error) { recordError(error, 'product create failed'); res.status(500).json({ error: 'Could not create product' }); }
});
app.put('/products/:id', async (req, res) => {
  const parsed = productSchema.partial().safeParse(req.body); if (!parsed.success) return res.status(400).json({ error: 'Invalid product' });
  const keys = Object.keys(parsed.data); if (!keys.length) return res.status(400).json({ error: 'No fields provided' });
  const values = Object.values(parsed.data); const set = keys.map((key, index) => `${key}=$${index + 1}`).join(',');
  try { const r = await pool.query(`UPDATE products SET ${set},updated_at=NOW() WHERE id=$${keys.length + 1} RETURNING *`, [...values, req.params.id]); if (!r.rows[0]) return res.status(404).json({ error: 'Product not found' }); res.json(r.rows[0]); }
  catch (error) { recordError(error, 'product update failed'); res.status(500).json({ error: 'Could not update product' }); }
});
app.delete('/products/:id', async (req, res) => {
  try { const r = await pool.query('DELETE FROM products WHERE id=$1 RETURNING id', [req.params.id]); if (!r.rows[0]) return res.status(404).json({ error: 'Product not found' }); res.status(204).send(); }
  catch (error) { recordError(error, 'product delete failed'); res.status(500).json({ error: 'Could not delete product' }); }
});

const typeDefs = gql`extend schema @link(url:"https://specs.apollo.dev/federation/v2.3", import:["@key"])
type Product { id: ID!, name: String!, description: String, price: Float!, stock: Int! }
type ProductPage { items: [Product!]!, page: Int!, limit: Int!, total: Int! }
type Mutation { createProduct(name:String!,description:String,price:Float!,stock:Int!): Product!, updateProduct(id:ID!,name:String,description:String,price:Float,stock:Int): Product, deleteProduct(id:ID!): Boolean! }
type Query { products(page:Int=1,limit:Int=20,search:String): ProductPage!, product(id:ID!): Product }`;

const resolvers = {
  Query: {
    products: async (_: unknown, args: any) => {
      const limit = Math.min(100, args.limit || 20); const page = args.page || 1; const offset = (page - 1) * limit; const search = args.search?.trim();
      const r = search
        ? await pool.query('SELECT * FROM products WHERE name ILIKE $1 ORDER BY created_at DESC LIMIT $2 OFFSET $3', [`%${search}%`, limit, offset])
        : await pool.query('SELECT * FROM products ORDER BY created_at DESC LIMIT $1 OFFSET $2', [limit, offset]);
      const c = await pool.query(search ? 'SELECT COUNT(*) FROM products WHERE name ILIKE $1' : 'SELECT COUNT(*) FROM products', search ? [`%${search}%`] : []);
      return { items: r.rows, page, limit, total: Number(c.rows[0].count) };
    },
    product: async (_: unknown, { id }: { id: string }) => { const r = await pool.query('SELECT * FROM products WHERE id=$1', [id]); return r.rows[0] || null; }
  },
  Mutation: {
    createProduct: async (_: unknown, args: any) => { const p = productSchema.safeParse(args); if (!p.success) throw new Error('Invalid product'); const r = await pool.query('INSERT INTO products(name,description,price,stock) VALUES($1,$2,$3,$4) RETURNING *', [p.data.name, p.data.description || null, p.data.price, p.data.stock]); return r.rows[0]; },
    updateProduct: async (_: unknown, args: any) => { const { id, ...input } = args; const keys = Object.keys(input).filter(k => input[k] != null); if (!keys.length) return null; const vals = keys.map(k => input[k]); const set = keys.map((k, i) => `${k}=$${i + 1}`).join(','); const r = await pool.query(`UPDATE products SET ${set},updated_at=NOW() WHERE id=$${keys.length + 1} RETURNING *`, [...vals, id]); return r.rows[0] || null; },
    deleteProduct: async (_: unknown, { id }: { id: string }) => { const r = await pool.query('DELETE FROM products WHERE id=$1', [id]); return (r.rowCount ?? 0) > 0; }
  }
};

async function start() {
  const subgraphSchema = buildSubgraphSchema(typeDefs);
  const schema = addResolversToSchema({ schema: subgraphSchema, resolvers });
  const server = new ApolloServer({ schema }); await server.start();
  app.use('/graphql', expressMiddleware(server));
  app.listen(Number(process.env.PORT || 3103), '0.0.0.0', () => log({ level: 'INFO', service: 'product-service', environment: process.env.ENVIRONMENT || 'development', message: `Product service listening on ${process.env.PORT || 3103}` }));
}
start().catch(error => { recordError(error, 'product startup failed'); process.exit(1); });
export { app, pool };
