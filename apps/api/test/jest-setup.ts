/**
 * Global Jest setup.
 *
 * Disable order-book file persistence in tests so unit and e2e specs never
 * touch the developer's `.data/orders.json`. Individual e2e specs that want to
 * assert persistence can override this by pointing `ORDERS_DB` at a temp file.
 */
process.env.ORDERS_PERSIST = process.env.ORDERS_PERSIST ?? 'false';
