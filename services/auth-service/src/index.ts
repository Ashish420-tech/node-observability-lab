import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import pg from 'pg';
import crypto from 'node:crypto';
import { ApolloServer } from '@apollo/server';
import { expressMiddleware } from '@apollo/server/express4';
import { buildSubgraphSchema } from '@apollo/subgraph';
import { gql } from 'graphql-tag';
import { trace, context } from '@opentelemetry/api';
import { startTelemetry, log, recordError } from '@node-observability/instrumentation';
import { addResolversToSchema } from '@graphql-tools/schema';

startTelemetry('auth-service');
const app = express();
const pool = new pg.Pool({
  host: process.env.POSTGRES_HOST || 'postgres', port: Number(process.env.POSTGRES_PORT || 5432),
  database: process.env.POSTGRES_DB || 'observability', user: process.env.POSTGRES_USER || 'observability',
  password: process.env.POSTGRES_PASSWORD, max: 20, idleTimeoutMillis: 30000
});
const jwtSecret = process.env.JWT_SECRET || 'development-only-change-me';

app.use(helmet()); app.use(cors({ origin: process.env.CORS_ORIGIN?.split(',') || ['http://localhost:4000'] }));
app.use(express.json({ limit: '100kb' }));
app.use(rateLimit({ windowMs: 60_000, max: 120, standardHeaders: true, legacyHeaders: false }));
app.use((req, res, next) => {
  const requestId = String(req.headers['x-request-id'] || crypto.randomUUID());
  res.setHeader('x-request-id', requestId);
  (req as any).requestId = requestId;
  next();
});

const registerSchema = z.object({ email: z.string().email(), password: z.string().min(8).max(72), name: z.string().trim().min(1).max(200) });
const loginSchema = z.object({ email: z.string().email(), password: z.string().min(1).max(72) });

async function authenticate(req: Request): Promise<{ userId: string } | null> {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return null;
  try { return jwt.verify(header.slice(7), jwtSecret) as { userId: string }; } catch { return null; }
}

app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'auth-service' }));
app.get('/ready', async (_req, res) => {
  try { await pool.query('SELECT 1'); res.json({ status: 'ready' }); } catch { res.status(503).json({ status: 'not_ready' }); }
});

app.post('/auth/register', async (req, res) => {
  const requestId = (req as any).requestId;
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid registration data', details: parsed.error.issues.map(i => i.path.join('.')) });
  const span = trace.getActiveSpan();
  span?.setAttribute('auth.operation', 'register');
  try {
    const { email, password, name } = parsed.data;
    const passwordHash = await bcrypt.hash(password, 12);
    const result = await pool.query('INSERT INTO users(email,password_hash,name) VALUES($1,$2,$3) RETURNING id,email,name,created_at', [email.toLowerCase(), passwordHash, name]);
    const user = result.rows[0];
    log({ level:'INFO', service:'auth-service', environment:process.env.ENVIRONMENT || 'development', message:'User registered', request_id:requestId, user_id:user.id });
    res.status(201).json({ user });
  } catch (error: any) {
    recordError(error, 'registration failed');
    if (error.code === '23505') return res.status(409).json({ error: 'Email already registered' });
    log({ level:'ERROR', service:'auth-service', environment:process.env.ENVIRONMENT || 'development', message:'Registration failed', request_id:requestId, error:error.message });
    res.status(500).json({ error: 'Registration failed' });
  }
});

app.post('/auth/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid credentials' });
  try {
    const result = await pool.query('SELECT id,email,password_hash,name FROM users WHERE email=$1', [parsed.data.email.toLowerCase()]);
    if (!result.rows[0] || !(await bcrypt.compare(parsed.data.password, result.rows[0].password_hash))) return res.status(401).json({ error: 'Invalid credentials' });
    const user = result.rows[0];
    const token = jwt.sign({ userId: user.id, email: user.email }, jwtSecret, { expiresIn: '1h', issuer: 'auth-service' });
    log({ level:'INFO', service:'auth-service', environment:process.env.ENVIRONMENT || 'development', message:'Login successful', request_id:(req as any).requestId, user_id:user.id });
    res.json({ token, user: { id:user.id, email:user.email, name:user.name } });
  } catch (error) { recordError(error, 'login failed'); res.status(500).json({ error: 'Login failed' }); }
});

app.get('/auth/profile', async (req, res) => {
  const auth = await authenticate(req);
  if (!auth) return res.status(401).json({ error: 'Unauthorized' });
  const result = await pool.query('SELECT id,email,name,created_at FROM users WHERE id=$1', [auth.userId]);
  if (!result.rows[0]) return res.status(404).json({ error: 'User not found' });
  res.json({ user: result.rows[0] });
});

app.post('/auth/validate', async (req, res) => {
  const auth = await authenticate(req); res.json({ valid: Boolean(auth), userId: auth?.userId });
});

const typeDefs = gql`extend schema @link(url: "https://specs.apollo.dev/federation/v2.3", import: ["@key"])
type User { id: ID!, email: String!, name: String! }
type AuthPayload { token: String!, user: User! }
type Mutation { register(email: String!, password: String!, name: String!): AuthPayload!, login(email: String!, password: String!): AuthPayload! }
type Query { me: User }`;
const resolvers = { Query:{ me:async (_:unknown, __:unknown, ctx:any) => { const auth=await authenticate(ctx.req); if(!auth)return null; const r=await pool.query('SELECT id,email,name FROM users WHERE id=$1',[auth.userId]); return r.rows[0] || null; }}, Mutation:{ register:async(_:unknown,args:any)=>{ const parsed=registerSchema.safeParse({...args,password:args.password}); if(!parsed.success) throw new Error('Invalid registration data'); const passwordHash=await bcrypt.hash(parsed.data.password,12); const r=await pool.query('INSERT INTO users(email,password_hash,name) VALUES($1,$2,$3) RETURNING id,email,name',[parsed.data.email.toLowerCase(),passwordHash,parsed.data.name]); const u=r.rows[0]; return {token:jwt.sign({userId:u.id,email:u.email},jwtSecret,{expiresIn:'1h'}),user:u}; }, login:async(_:unknown,args:any)=>{ const r=await pool.query('SELECT id,email,password_hash,name FROM users WHERE email=$1',[args.email.toLowerCase()]); if(!r.rows[0]||!(await bcrypt.compare(args.password,r.rows[0].password_hash)))throw new Error('Invalid credentials'); const u=r.rows[0]; return {token:jwt.sign({userId:u.id,email:u.email},jwtSecret,{expiresIn:'1h'}),user:{id:u.id,email:u.email,name:u.name}}; } } };

async function start() {
  const subgraphSchema = buildSubgraphSchema(typeDefs);
  const schema = addResolversToSchema({ schema: subgraphSchema, resolvers });
  const server = new ApolloServer({ schema }); await server.start();
  app.use('/graphql', expressMiddleware(server, { context: async ({ req }) => ({ req }) }));
  const port = Number(process.env.PORT || 3102);
  app.listen(port, '0.0.0.0', () => log({level:'INFO',service:'auth-service',environment:process.env.ENVIRONMENT||'development',message:`Auth service listening on ${port}`}));
}
start().catch(error=>{recordError(error,'auth service startup failed');process.exit(1)});
export { app, pool };
