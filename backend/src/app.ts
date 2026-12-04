import fs from 'fs';
import express, { Express } from 'express';
import { HealthController } from './controllers/health.controller';
import { HealthService } from './services/health.service';
import { HealthRepository } from './repositories/health.repository';
import { WarehouseController } from './controllers/warehouse.controller';
import { WarehouseService } from './services/warehouse.service';
import { WarehouseRepository } from './repositories/warehouse.repository';
import { CategoryController } from './controllers/category.controller';
import { CategoryService } from './services/category.service';
import { CategoryRepository } from './repositories/category.repository';
import { ProductController } from './controllers/product.controller';
import { ProductService } from './services/product.service';
import { ProductRepository } from './repositories/product.repository';
import { CustomerController } from './controllers/customer.controller';
import { CustomerService } from './services/customer.service';
import { CustomerRepository } from './repositories/customer.repository';
import { StockController } from './controllers/stock.controller';
import { StockService } from './services/stock.service';
import { StockRepository } from './repositories/stock.repository';
import { MovementRepository } from './repositories/movement.repository';
import { OrderController } from './controllers/order.controller';
import { OrderService } from './services/order.service';
import { OrderRepository } from './repositories/order.repository';
import { ReportController } from './controllers/report.controller';
import { ReportService } from './services/report.service';
import { ReportRepository } from './repositories/report.repository';
import { createApiRouter } from './routes';
import { errorHandler } from './middleware/errorHandler';
import { getPool } from './db/pool';

export interface AppDependencies {
  healthController?: HealthController;
  warehouseController?: WarehouseController;
  categoryController?: CategoryController;
  productController?: ProductController;
  customerController?: CustomerController;
  stockController?: StockController;
  orderController?: OrderController;
  reportController?: ReportController;
  frontendDir?: string;
}

export function createApp(deps: AppDependencies = {}): Express {
  const app = express();

  app.use(express.json());

  const hasOnlyCustomHealth =
    deps.healthController !== undefined &&
    deps.warehouseController === undefined &&
    deps.categoryController === undefined &&
    deps.productController === undefined &&
    deps.customerController === undefined &&
    deps.stockController === undefined &&
    deps.orderController === undefined &&
    deps.reportController === undefined;

  if (hasOnlyCustomHealth) {
    app.use('/api', createApiRouter({ healthController: deps.healthController! }));
  } else {
    const pool = getPool();

    const warehouseRepo = new WarehouseRepository(pool);
    const categoryRepo = new CategoryRepository(pool);
    const productRepo = new ProductRepository(pool);
    const customerRepo = new CustomerRepository(pool);
    const stockRepo = new StockRepository(pool);
    const movementRepo = new MovementRepository(pool);
    const orderRepo = new OrderRepository(pool);
    const reportRepo = new ReportRepository(pool);

    const healthController =
      deps.healthController ??
      new HealthController(new HealthService(new HealthRepository(pool)));
    const warehouseController =
      deps.warehouseController ?? new WarehouseController(new WarehouseService(warehouseRepo));
    const categoryController =
      deps.categoryController ?? new CategoryController(new CategoryService(categoryRepo));
    const productController =
      deps.productController ??
      new ProductController(
        new ProductService(productRepo, categoryRepo, warehouseRepo, stockRepo)
      );
    const customerController =
      deps.customerController ?? new CustomerController(new CustomerService(customerRepo));
    const stockController =
      deps.stockController ??
      new StockController(new StockService(productRepo, warehouseRepo, stockRepo, movementRepo));
    const orderController =
      deps.orderController ??
      new OrderController(
        new OrderService(orderRepo, customerRepo, productRepo, warehouseRepo, stockRepo, movementRepo)
      );
    const reportController =
      deps.reportController ?? new ReportController(new ReportService(reportRepo));

    app.use(
      '/api',
      createApiRouter({
        healthController,
        warehouseController,
        categoryController,
        productController,
        customerController,
        stockController,
        orderController,
        reportController,
      })
    );
  }

  // Neznámé API endpointy vrátí čisté JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({
      error: 'NOT_FOUND',
      message: 'Požadovaný API endpoint neexistuje.',
    });
  });

  // Statické servírování responzivního frontendu (bez CORS komplikací)
  if (deps.frontendDir && fs.existsSync(deps.frontendDir)) {
    app.use(express.static(deps.frontendDir));
  }

  app.use(errorHandler);

  return app;
}
