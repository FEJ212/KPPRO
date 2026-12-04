import crypto from 'crypto';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app';
import { getPool, closePool } from '../../src/db/pool';

const hasDatabase = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDatabase)('PostgreSQL integrační testy (objednávky, ceny, rollback, storno)', () => {
  const app = createApp();
  const suffix = crypto.randomBytes(4).toString('hex');

  let hkWarehouseId: number;
  let trWarehouseId: number;
  let testCustomerId: number;
  let testProductId: number;
  let createdOrderId: number;

  beforeAll(async () => {
    // Načtení existujících skladů HK a TR ze seed migrace
    const whRes = await request(app).get('/api/warehouses');
    expect(whRes.status).toBe(200);
    const hk = whRes.body.find((w: { code: string }) => w.code === 'HK');
    const tr = whRes.body.find((w: { code: string }) => w.code === 'TR');
    expect(hk).toBeDefined();
    expect(tr).toBeDefined();
    hkWarehouseId = hk.id;
    trWarehouseId = tr.id;

    // Vytvoření izolovaného syntetického zákazníka
    const custRes = await request(app)
      .post('/api/customers')
      .send({
        name: `Integrační Test ${suffix}`,
        email: `inttest-${suffix}@example.cz`,
        phone: '+420 700 999 000',
      });
    expect(custRes.status).toBe(201);
    testCustomerId = custRes.body.id;

    // Vytvoření izolovaného syntetického produktu s M:N kategoriemi
    const catRes = await request(app).get('/api/categories');
    const categoryIds = catRes.body.slice(0, 2).map((c: { id: number }) => c.id);

    const prodRes = await request(app)
      .post('/api/products')
      .send({
        code: `INT-${suffix.toUpperCase()}`,
        name: `Testovací hračka ${suffix}`,
        purchasePrice: 100,
        sellingPrice: 250,
        minStockLevel: 5,
        categoryIds,
      });
    expect(prodRes.status).toBe(201);
    testProductId = prodRes.body.id;

    // Naskladnění: HK = 5 ks, TR = 4 ks
    const r1 = await request(app).post('/api/stock/receipt').send({
      productId: testProductId,
      warehouseId: hkWarehouseId,
      quantity: 5,
      note: 'Integrační test - příjem HK',
    });
    expect(r1.status).toBe(201);

    const r2 = await request(app).post('/api/stock/receipt').send({
      productId: testProductId,
      warehouseId: trWarehouseId,
      quantity: 4,
      note: 'Integrační test - příjem TR',
    });
    expect(r2.status).toBe(201);
  });

  afterAll(async () => {
    const pool = getPool();
    // Bezpečný úklid pouze testovacích záznamů v opačném pořadí cizích klíčů
    if (testProductId) {
      await pool.query('DELETE FROM stock_movements WHERE product_id = $1', [testProductId]);
    }
    if (testCustomerId) {
      await pool.query(
        'DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE customer_id = $1)',
        [testCustomerId]
      );
      await pool.query('DELETE FROM orders WHERE customer_id = $1', [testCustomerId]);
    }
    if (testProductId) {
      await pool.query('DELETE FROM warehouse_stocks WHERE product_id = $1', [testProductId]);
      await pool.query('DELETE FROM product_categories WHERE product_id = $1', [testProductId]);
      await pool.query('DELETE FROM products WHERE id = $1', [testProductId]);
    }
    if (testCustomerId) {
      await pool.query('DELETE FROM customers WHERE id = $1', [testCustomerId]);
    }
    await closePool();
  });

  it('transakčně vytvoří multi-warehouse objednávku, ihned odečte zásoby a zapíše audit log', async () => {
    const res = await request(app)
      .post('/api/orders')
      .send({
        customerId: testCustomerId,
        items: [
          { productId: testProductId, warehouseId: hkWarehouseId, quantity: 3 },
          { productId: testProductId, warehouseId: trWarehouseId, quantity: 2 },
        ],
      });

    expect(res.status).toBe(201);
    createdOrderId = res.body.id;
    expect(res.body.status).toBe('CONFIRMED');
    expect(res.body.totalPrice).toBe(1250); // (3 + 2) * 250
    expect(res.body.items).toHaveLength(2);

    // Ověření okamžitého odpisu v DB: HK 5->2, TR 4->2
    const prodRes = await request(app).get(`/api/products/${testProductId}`);
    const hkStock = prodRes.body.stocks.find((s: { warehouseId: number }) => s.warehouseId === hkWarehouseId);
    const trStock = prodRes.body.stocks.find((s: { warehouseId: number }) => s.warehouseId === trWarehouseId);
    expect(hkStock.quantity).toBe(2);
    expect(trStock.quantity).toBe(2);

    // Ověření audit logu
    const movRes = await request(app).get(`/api/movements?productId=${testProductId}&type=OUTGOING_ORDER`);
    expect(movRes.status).toBe(200);
    expect(movRes.body).toHaveLength(2);
    expect(movRes.body.every((m: { referenceOrderId: number; direction: string }) => m.referenceOrderId === createdOrderId && m.direction === 'OUT')).toBe(true);
  });

  it('zachová neměnnou historickou cenu v objednávce i po zdražení produktu v ceníku', async () => {
    const patchRes = await request(app)
      .patch(`/api/products/${testProductId}`)
      .send({ sellingPrice: 999 });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.sellingPrice).toBe(999);

    const orderRes = await request(app).get(`/api/orders/${createdOrderId}`);
    expect(orderRes.status).toBe(200);
    expect(orderRes.body.totalPrice).toBe(1250);
    expect(orderRes.body.items.every((i: { unitPrice: number }) => i.unitPrice === 250)).toBe(true);
  });

  it('při nedostatku na jednom ze skladů vrátí 409 a provede atomický ROLLBACK (nezmizí ani kus z HK)', async () => {
    // HK má 2 ks (stačí pro 2), TR má 2 ks (nestačí pro 10) -> celá transakce se musí vrátit
    const failRes = await request(app)
      .post('/api/orders')
      .send({
        customerId: testCustomerId,
        items: [
          { productId: testProductId, warehouseId: hkWarehouseId, quantity: 2 },
          { productId: testProductId, warehouseId: trWarehouseId, quantity: 10 },
        ],
      });

    expect(failRes.status).toBe(409);
    expect(failRes.body.error).toBe('INSUFFICIENT_STOCK');

    // Stav HK i TR zůstává nedotčen (2 a 2)
    const prodRes = await request(app).get(`/api/products/${testProductId}`);
    const hkStock = prodRes.body.stocks.find((s: { warehouseId: number }) => s.warehouseId === hkWarehouseId);
    const trStock = prodRes.body.stocks.find((s: { warehouseId: number }) => s.warehouseId === trWarehouseId);
    expect(hkStock.quantity).toBe(2);
    expect(trStock.quantity).toBe(2);
  });

  it('při stornu vrátí zásoby zpět na původní sklady a zapíše ORDER_CANCEL_RETURN', async () => {
    const cancelRes = await request(app)
      .post(`/api/orders/${createdOrderId}/cancel`)
      .send({ note: 'Integrační test storna' });

    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.status).toBe('CANCELLED');

    const prodRes = await request(app).get(`/api/products/${testProductId}`);
    const hkStock = prodRes.body.stocks.find((s: { warehouseId: number }) => s.warehouseId === hkWarehouseId);
    const trStock = prodRes.body.stocks.find((s: { warehouseId: number }) => s.warehouseId === trWarehouseId);
    expect(hkStock.quantity).toBe(5);
    expect(trStock.quantity).toBe(4);

    const movRes = await request(app).get(`/api/movements?productId=${testProductId}&type=ORDER_CANCEL_RETURN`);
    expect(movRes.status).toBe(200);
    expect(movRes.body).toHaveLength(2);
  });

  it('vynucuje zákaz záporných hodnot i na úrovni databázového CHECK omezení a zákaz mazání zákazníka', async () => {
    const pool = getPool();

    // 1. Přímý pokus o záporný stav musí zablokovat PostgreSQL CHECK (23514)
    await expect(
      pool.query(
        'UPDATE warehouse_stocks SET quantity = -1 WHERE product_id = $1 AND warehouse_id = $2',
        [testProductId, hkWarehouseId]
      )
    ).rejects.toMatchObject({ code: '23514' });

    // 2. API nemá DELETE /api/customers/:id (vrací 404)
    const delApiRes = await request(app).delete(`/api/customers/${testCustomerId}`);
    expect(delApiRes.status).toBe(404);

    // 3. Přímé smazání zákazníka s objednávkou zablokuje PostgreSQL ON DELETE RESTRICT (23503)
    await expect(
      pool.query('DELETE FROM customers WHERE id = $1', [testCustomerId])
    ).rejects.toMatchObject({ code: '23503' });
  });

  it('vrací reporty low-stock („co hoří“) i měsíční obrat podle kategorií', async () => {
    const lowStockRes = await request(app).get('/api/reports/low-stock?warehouse=HK');
    expect(lowStockRes.status).toBe(200);
    expect(Array.isArray(lowStockRes.body)).toBe(true);
    // Seed data mají HRC-001-MOD na HK (6 < 15), HRC-003 (4 < 10), HRC-004 (1 < 3)
    expect(lowStockRes.body.length).toBeGreaterThanOrEqual(3);

    const revRes = await request(app).get('/api/reports/monthly-revenue?month=2026-10');
    expect(revRes.status).toBe(200);
    expect(revRes.body.month).toBe('2026-10');
    expect(revRes.body.totalOrders).toBeGreaterThanOrEqual(3);
    expect(revRes.body.totalNetRevenue).toBeGreaterThanOrEqual(5120);
    expect(Array.isArray(revRes.body.categories)).toBe(true);
  });
});
