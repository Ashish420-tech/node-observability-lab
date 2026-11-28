INSERT INTO users(email,password_hash,name)
VALUES ('demo@example.com','$2b$12$D4fN0exampleHashReplaceOnLogin','Demo User')
ON CONFLICT(email) DO NOTHING;

-- Seeded products for smoke and demo testing.
INSERT INTO products(name,description,price,stock) VALUES
('Laptop','Developer laptop',1299.00,25),
('Keyboard','Mechanical keyboard',129.50,100),
('Monitor','27-inch QHD monitor',399.00,40);
