/** Registro dei tool esposti dal server MCP (7 di lettura, 3 di scrittura). */
import type { NovaDeskTool } from './tool';
import {
  checkStockTool,
  getCustomerTool,
  getOrderTool,
  getProductDetailsTool,
  getSalesSummaryTool,
  listOrdersTool,
  searchProductsTool,
} from './tools/read-tools';
import { cancelOrderTool, createOrderTool, updateStockTool } from './tools/write-tools';

export class ToolRegistry {
  private readonly byName: Map<string, NovaDeskTool>;

  constructor(private readonly tools: NovaDeskTool[]) {
    this.byName = new Map(tools.map((t) => [t.name, t]));
    if (this.byName.size !== tools.length) throw new Error('Nomi di tool duplicati nel registro');
  }

  all(): NovaDeskTool[] {
    return [...this.tools];
  }

  get(name: string): NovaDeskTool | undefined {
    return this.byName.get(name);
  }
}

export const TOOL_REGISTRY = new ToolRegistry([
  searchProductsTool,
  getProductDetailsTool,
  checkStockTool,
  getCustomerTool,
  getOrderTool,
  listOrdersTool,
  getSalesSummaryTool,
  createOrderTool,
  cancelOrderTool,
  updateStockTool,
] as unknown as NovaDeskTool[]);
