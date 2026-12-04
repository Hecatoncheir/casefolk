export const orderStatuses = {
  received: 'Принят',
  in_progress: 'В работе',
  ready: 'Готов',
  completed: 'Выполнен',
  cancelled: 'Отменён',
};

export function orderStatus(order) {
  return Object.hasOwn(orderStatuses, order.status) ? order.status : 'received';
}
