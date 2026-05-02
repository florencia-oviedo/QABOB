/**
 * OrderProcessor - E-commerce Order Processing System
 * 
 * This module handles complex order processing with:
 * - Async operations (database, payment gateway, inventory)
 * - Business logic (discounts, tax calculations, stock validation)
 * - External dependencies (DB, payment API, notification service)
 * - Error handling and retry logic
 * - Multiple edge cases
 */

const database = require('./database');
const paymentGateway = require('./paymentGateway');
const inventoryService = require('./inventoryService');
const notificationService = require('./notificationService');
const logger = require('./logger');

class OrderProcessor {
  constructor(config = {}) {
    this.maxRetries = config.maxRetries || 3;
    this.taxRate = config.taxRate || 0.21; // 21% IVA
    this.freeShippingThreshold = config.freeShippingThreshold || 5000;
  }

  /**
   * Process a complete order with validation, payment, and notifications
   * @param {Object} orderData - Order information
   * @param {string} orderData.userId - Customer ID
   * @param {Array} orderData.items - Array of {productId, quantity, price}
   * @param {string} orderData.shippingAddress - Delivery address
   * @param {string} orderData.paymentMethod - Payment method ID
   * @param {string} orderData.couponCode - Optional discount coupon
   * @returns {Promise<Object>} Processed order with confirmation
   */
  async processOrder(orderData) {
    try {
      // Step 1: Validate order data
      this.validateOrderData(orderData);

      // Step 2: Get customer information
      const customer = await database.getCustomer(orderData.userId);
      if (!customer) {
        throw new Error('Customer not found');
      }

      if (customer.status === 'blocked') {
        throw new Error('Customer account is blocked');
      }

      // Step 3: Validate stock availability
      await this.validateStock(orderData.items);

      // Step 4: Calculate totals with discounts
      const pricing = await this.calculatePricing(orderData.items, orderData.couponCode);

      // Step 5: Process payment
      const payment = await this.processPayment(
        customer,
        pricing.total,
        orderData.paymentMethod
      );

      // Step 6: Reserve inventory
      await this.reserveInventory(orderData.items);

      // Step 7: Create order in database
      const order = await database.createOrder({
        userId: customer.id,
        items: orderData.items,
        subtotal: pricing.subtotal,
        discount: pricing.discount,
        tax: pricing.tax,
        shipping: pricing.shipping,
        total: pricing.total,
        shippingAddress: orderData.shippingAddress,
        paymentId: payment.id,
        status: 'confirmed',
        createdAt: new Date()
      });

      // Step 8: Send confirmation notifications
      await this.sendNotifications(customer, order);

      logger.info(`Order ${order.id} processed successfully for customer ${customer.id}`);

      return {
        success: true,
        orderId: order.id,
        total: pricing.total,
        estimatedDelivery: this.calculateDeliveryDate(),
        trackingNumber: this.generateTrackingNumber(order.id)
      };

    } catch (error) {
      logger.error(`Order processing failed: ${error.message}`);
      await this.rollbackOrder(orderData);
      throw error;
    }
  }

  validateOrderData(data) {
    if (!data || typeof data !== 'object') {
      throw new Error('Invalid order data');
    }

    if (!data.userId || typeof data.userId !== 'string') {
      throw new Error('Invalid user ID');
    }

    if (!Array.isArray(data.items) || data.items.length === 0) {
      throw new Error('Order must contain at least one item');
    }

    for (const item of data.items) {
      if (!item.productId || !item.quantity || !item.price) {
        throw new Error('Invalid item data');
      }

      if (item.quantity <= 0 || item.quantity > 100) {
        throw new Error('Invalid item quantity');
      }

      if (item.price <= 0) {
        throw new Error('Invalid item price');
      }
    }

    if (!data.shippingAddress || data.shippingAddress.length < 10) {
      throw new Error('Invalid shipping address');
    }

    if (!data.paymentMethod) {
      throw new Error('Payment method is required');
    }
  }

  async validateStock(items) {
    for (const item of items) {
      const stock = await inventoryService.checkStock(item.productId);
      
      if (stock < item.quantity) {
        throw new Error(`Insufficient stock for product ${item.productId}`);
      }
    }
  }

  async calculatePricing(items, couponCode) {
    const subtotal = items.reduce((sum, item) => sum + (item.price * item.quantity), 0);

    let discount = 0;
    if (couponCode) {
      const coupon = await database.getCoupon(couponCode);
      if (coupon && coupon.isValid && new Date(coupon.expiresAt) > new Date()) {
        if (coupon.type === 'percentage') {
          discount = subtotal * (coupon.value / 100);
        } else if (coupon.type === 'fixed') {
          discount = Math.min(coupon.value, subtotal);
        }
      }
    }

    const subtotalAfterDiscount = subtotal - discount;
    const tax = subtotalAfterDiscount * this.taxRate;
    const shipping = subtotalAfterDiscount >= this.freeShippingThreshold ? 0 : 500;
    const total = subtotalAfterDiscount + tax + shipping;

    return {
      subtotal,
      discount,
      tax: Math.round(tax * 100) / 100,
      shipping,
      total: Math.round(total * 100) / 100
    };
  }

  async processPayment(customer, amount, paymentMethod) {
    let lastError;

    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      try {
        const payment = await paymentGateway.charge({
          customerId: customer.id,
          amount: amount,
          currency: 'ARS',
          paymentMethod: paymentMethod,
          description: `Order payment for customer ${customer.email}`,
          metadata: { attempt: attempt, timestamp: new Date().toISOString() }
        });

        return payment;

      } catch (error) {
        lastError = error;
        
        if (error.code === 'card_declined' || error.code === 'insufficient_funds') {
          throw error;
        }

        if (attempt < this.maxRetries) {
          await this.sleep(1000 * attempt);
        }
      }
    }

    throw new Error(`Payment failed after ${this.maxRetries} attempts: ${lastError.message}`);
  }

  async reserveInventory(items) {
    const reservations = [];

    try {
      for (const item of items) {
        const reservation = await inventoryService.reserve(item.productId, item.quantity);
        reservations.push(reservation);
      }
      return reservations;
    } catch (error) {
      for (const reservation of reservations) {
        await inventoryService.cancelReservation(reservation.id);
      }
      throw error;
    }
  }

  async sendNotifications(customer, order) {
    const promises = [];

    if (customer.email) {
      promises.push(
        notificationService.sendEmail({
          to: customer.email,
          subject: `Order Confirmation #${order.id}`,
          template: 'order-confirmation',
          data: {
            customerName: customer.name,
            orderId: order.id,
            total: order.total,
            items: order.items
          }
        })
      );
    }

    if (customer.phone && order.total > 10000) {
      promises.push(
        notificationService.sendSMS({
          to: customer.phone,
          message: `Your order #${order.id} for $${order.total} has been confirmed!`
        })
      );
    }

    await Promise.allSettled(promises);
  }

  async rollbackOrder(orderData) {
    try {
      if (orderData.items) {
        for (const item of orderData.items) {
          await inventoryService.cancelReservation(item.productId).catch(() => {});
        }
      }
    } catch (error) {
      logger.error(`Rollback failed: ${error.message}`);
    }
  }

  calculateDeliveryDate() {
    const date = new Date();
    date.setDate(date.getDate() + 5);
    return date.toISOString().split('T')[0];
  }

  generateTrackingNumber(orderId) {
    return `TRK-${orderId}-${Date.now().toString(36).toUpperCase()}`;
  }

  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  async cancelOrder(orderId, reason) {
    const order = await database.getOrder(orderId);
    
    if (!order) {
      throw new Error('Order not found');
    }

    if (order.status === 'shipped' || order.status === 'delivered') {
      throw new Error('Cannot cancel order that has been shipped');
    }

    if (order.paymentId) {
      await paymentGateway.refund(order.paymentId, order.total);
    }

    for (const item of order.items) {
      await inventoryService.release(item.productId, item.quantity);
    }

    await database.updateOrder(orderId, {
      status: 'cancelled',
      cancelReason: reason,
      cancelledAt: new Date()
    });

    return { success: true, orderId, status: 'cancelled' };
  }
}

module.exports = OrderProcessor;

// Made with Bob
