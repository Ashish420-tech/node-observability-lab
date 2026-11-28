import fs from 'node:fs';
const file = 'gateway/supergraph.graphql';
if (!fs.existsSync(file)) throw new Error(`${file} missing`);
const text = fs.readFileSync(file, 'utf8');
for (const required of ['Query', 'Mutation', 'me:', 'products(', 'product(id', 'orders:', 'order(id', 'register(', 'createOrder(']) {
  if (!text.includes(required)) throw new Error(`Missing ${required} in supergraph`);
}
console.log('Supergraph SDL structure validated');
