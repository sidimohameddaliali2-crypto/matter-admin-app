export function classifyUploadRow({ customerId, idGenerated = false }, { byEmail = null, byId = null }) {
  if (!byEmail && !byId) return { action: 'create' };

  if (byEmail && byId) {
    if (String(byEmail._id) === String(byId._id)) return { action: 'update', customer: byId };
    return {
      action: 'conflict',
      reason: `email belongs to ${byEmail.customerId} but customer ID "${customerId}" belongs to a different customer (${byId.customerId})`,
      existingCustomerId: byEmail.customerId,
      otherCustomerId: byId.customerId
    };
  }

  if (byId) return { action: 'update', customer: byId };

  if (idGenerated || byEmail.customerId === customerId) return { action: 'update', customer: byEmail };
  return {
    action: 'conflict',
    reason: `this email already belongs to ${byEmail.customerId}; supplied customer ID "${customerId}" was not applied (use Rename ID to change an ID)`,
    existingCustomerId: byEmail.customerId,
    otherCustomerId: null
  };
}
