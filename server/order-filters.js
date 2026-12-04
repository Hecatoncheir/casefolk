export function filterOrders(orders, { search = '', from = '', to = '' }) {
  const query = search.trim().toLocaleLowerCase('ru');
  return orders.filter(order => {
    const contact = [order.number, order.buildName, ...Object.values(order.contact)].join(' ').toLocaleLowerCase('ru');
    return contact.includes(query) && (!from || order.date >= from) && (!to || order.date <= to);
  });
}
