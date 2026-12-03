// An older driver worker falls back to Cache Storage for every /api GET.
// Check the actual controller before requesting permission-dependent history.
export async function canReadDeliveryHistory(serviceWorker) {
  if (!serviceWorker) return true;
  const controller = serviceWorker.controller;
  if (!controller) return !await serviceWorker.getRegistration() && !serviceWorker.controller;

  return new Promise(resolve => {
    const { port1, port2 } = new MessageChannel();
    function finish(supported) {
      clearTimeout(timer);
      port1.close();
      resolve(supported && serviceWorker.controller === controller);
    }
    const timer = setTimeout(() => finish(false), 1200);
    port1.onmessage = event => finish(event.data === 'delivery-history-v1');
    try {
      controller.postMessage({ type: 'DELIVERY_HISTORY_NETWORK_ONLY' }, [port2]);
    } catch {
      port2.close();
      finish(false);
    }
  });
}
