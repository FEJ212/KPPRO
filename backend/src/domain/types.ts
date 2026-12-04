export type StockMovementType =
  | 'INCOMING_RECEIPT'
  | 'OUTGOING_ORDER'
  | 'ORDER_CANCEL_RETURN'
  | 'TRANSFER_OUT'
  | 'TRANSFER_IN'
  | 'INVENTORY_SURPLUS'
  | 'INVENTORY_SHORTAGE';

export type MovementDirection = 'IN' | 'OUT';

export interface Warehouse {
  id: number;
  code: string;
  name: string;
  address: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface Category {
  id: number;
  name: string;
  slug: string;
  parentId: number | null;
  createdAt: string;
}

export interface ProductStockEntry {
  warehouseId: number;
  warehouseCode: string;
  warehouseName: string;
  quantity: number;
  updatedAt: string;
}

export interface Product {
  id: number;
  code: string;
  name: string;
  description: string | null;
  purchasePrice: number;
  sellingPrice: number;
  minStockLevel: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProductWithDetails extends Product {
  categories: Pick<Category, 'id' | 'name' | 'slug'>[];
  stocks: ProductStockEntry[];
  totalQuantity: number;
}

export interface WarehouseStock {
  id: number;
  productId: number;
  warehouseId: number;
  quantity: number;
  updatedAt: string;
}

export interface Customer {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  createdAt: string;
}

export interface StockMovement {
  id: number;
  productId: number;
  productCode?: string;
  productName?: string;
  warehouseId: number;
  warehouseCode?: string;
  warehouseName?: string;
  type: StockMovementType;
  direction: MovementDirection;
  quantity: number;
  balanceAfter: number;
  referenceOrderId: number | null;
  transferGroupId: string | null;
  note: string | null;
  createdAt: string;
}

export type OrderStatus = 'CONFIRMED' | 'PAID' | 'DISPATCHED' | 'CANCELLED';

export interface OrderItem {
  id: number;
  orderId: number;
  productId: number;
  productCode?: string;
  productName?: string;
  warehouseId: number;
  warehouseCode?: string;
  warehouseName?: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface Order {
  id: number;
  orderNumber: string;
  customerId: number;
  customerName?: string;
  customerEmail?: string;
  status: OrderStatus;
  totalPrice: number;
  createdAt: string;
  updatedAt: string;
}

export interface OrderWithItems extends Order {
  items: OrderItem[];
}

export interface LowStockReportItem {
  productId: number;
  productCode: string;
  productName: string;
  minStockLevel: number;
  warehouseId: number;
  warehouseCode: string;
  warehouseName: string;
  warehouseQuantity: number;
  totalQuantity: number;
  otherWarehousesQuantity: number;
  deficit: number;
  suggestedAction: 'TRANSFER_FROM_OTHER_WAREHOUSE' | 'REORDER_SUPPLIER';
}

export interface CategoryRevenueEntry {
  categoryId: number;
  categoryName: string;
  categorySlug: string;
  orderCount: number;
  unitsSold: number;
  revenue: number;
}

export interface MonthlyRevenueReport {
  month: string;
  totalNetRevenue: number;
  totalOrders: number;
  note: string;
  categories: CategoryRevenueEntry[];
}
