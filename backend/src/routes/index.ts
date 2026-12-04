import { Router } from 'express';
import { HealthController } from '../controllers/health.controller';
import { WarehouseController } from '../controllers/warehouse.controller';
import { CategoryController } from '../controllers/category.controller';
import { ProductController } from '../controllers/product.controller';
import { CustomerController } from '../controllers/customer.controller';
import { StockController } from '../controllers/stock.controller';

export interface ApiRouterDeps {
  healthController: HealthController;
  warehouseController?: WarehouseController;
  categoryController?: CategoryController;
  productController?: ProductController;
  customerController?: CustomerController;
  stockController?: StockController;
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

  return router;
}
