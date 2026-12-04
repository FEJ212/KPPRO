import { Router } from 'express';
import { HealthController } from '../controllers/health.controller';
import { WarehouseController } from '../controllers/warehouse.controller';
import { CategoryController } from '../controllers/category.controller';
import { ProductController } from '../controllers/product.controller';
import { CustomerController } from '../controllers/customer.controller';
import { StockController } from '../controllers/stock.controller';
import { OrderController } from '../controllers/order.controller';
import { ReportController } from '../controllers/report.controller';

export interface ApiRouterDeps {
  healthController: HealthController;
  warehouseController?: WarehouseController;
  categoryController?: CategoryController;
  productController?: ProductController;
  customerController?: CustomerController;
  stockController?: StockController;
  orderController?: OrderController;
  reportController?: ReportController;
}

export function createApiRouter(deps: ApiRouterDeps): Router {
  const router = Router();

  router.get('/health', deps.healthController.getHealth);

  if (deps.warehouseController) {
    router.get('/warehouses', deps.warehouseController.list);
  }

  if (deps.categoryController) {
    router.get('/categories', deps.categoryController.list);
    router.post('/categories', deps.categoryController.create);
  }

  if (deps.productController) {
    router.get('/products', deps.productController.list);
    router.get('/products/:id', deps.productController.getById);
    router.post('/products', deps.productController.create);
    router.patch('/products/:id', deps.productController.update);
  }

  if (deps.customerController) {
    router.get('/customers', deps.customerController.list);
    router.get('/customers/:id', deps.customerController.getById);
    router.post('/customers', deps.customerController.create);
  }

  if (deps.stockController) {
    router.get('/movements', deps.stockController.listMovements);
    router.post('/stock/receipt', deps.stockController.receive);
    router.post('/stock/transfer', deps.stockController.transfer);
    router.post('/stock/inventory', deps.stockController.inventory);
  }

  if (deps.orderController) {
    router.get('/orders', deps.orderController.list);
    router.get('/orders/:id', deps.orderController.getById);
    router.post('/orders', deps.orderController.create);
    router.patch('/orders/:id/status', deps.orderController.updateStatus);
    router.post('/orders/:id/cancel', deps.orderController.cancel);
  }

  if (deps.reportController) {
    router.get('/reports/low-stock', deps.reportController.lowStock);
    router.get('/reports/monthly-revenue', deps.reportController.monthlyRevenue);
  }

  return router;
}
