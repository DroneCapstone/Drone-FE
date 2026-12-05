import { operatorApiRequest, OperatorApiError } from './orderApi';

export interface OperatorProfile {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: string;
}

export const operatorProfileKey = (userId: string) => ['operator', 'profile', userId] as const;

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';
}

export function mapOperatorProfile(payload: unknown, expectedId: string): OperatorProfile {
  const root = record(payload);
  const data = record(root?.data) ?? root;
  const user = record(data?.user) ?? record(data?.profile) ?? data;
  const id = text(user?.id ?? user?.user_id ?? user?.userId);
  const email = text(user?.email);
  const role = text(user?.role ?? user?.user_role ?? user?.userRole);
  if (!id || id !== expectedId || !email || role.toLowerCase() !== 'operator') {
    throw new Error('The server did not return the signed-in Operator profile.');
  }
  return {
    id, email, role,
    name: text(user?.name) || text(user?.full_name) || text(user?.fullName) || text(user?.username),
    phone: text(user?.phone ?? user?.phone_number ?? user?.phoneNumber),
  };
}

export async function getOperatorProfile(userId: string, signal?: AbortSignal) {
  return mapOperatorProfile(await operatorApiRequest<unknown>('/users/me', { signal }), userId);
}

// Shared Users router, as used by Technician (name) and Customer (phone).
// Verify a fresh GET rather than assuming an unknown PATCH field was accepted.
export async function updateOperatorProfile(previous: OperatorProfile, next: Pick<OperatorProfile, 'name' | 'phone'>) {
  const changeName = next.name !== previous.name;
  const changePhone = next.phone !== previous.phone;
  const makePayload = (nameKey: string, phoneKey: string) => ({
    ...(changeName ? { [nameKey]: next.name } : {}),
    ...(changePhone ? { [phoneKey]: next.phone } : {}),
  });
  if (!changeName && !changePhone) return previous;
  let useAliases = false;
  try {
    await operatorApiRequest<unknown>('/users/me', { method: 'PATCH', body: JSON.stringify(makePayload('name', 'phone')) });
  } catch (error) {
    if (!(error instanceof OperatorApiError) || error.status !== 422) throw error;
    useAliases = true;
  }
  let confirmed = await getOperatorProfile(previous.id);
  // Some versions of the shared API accept full_name / phone_number instead.
  // Only retry fields that have not actually changed, never overwrite a third value.
  const nameNeedsAlias = changeName && confirmed.name === previous.name;
  const phoneNeedsAlias = changePhone && confirmed.phone === previous.phone;
  if (useAliases || nameNeedsAlias || phoneNeedsAlias) {
    const aliases = {
      ...(nameNeedsAlias ? { full_name: next.name } : {}),
      ...(phoneNeedsAlias ? { phone_number: next.phone } : {}),
    };
    if (Object.keys(aliases).length) {
      await operatorApiRequest<unknown>('/users/me', { method: 'PATCH', body: JSON.stringify(aliases) });
      confirmed = await getOperatorProfile(previous.id);
    }
  }
  return confirmed;
}

export async function changeOperatorPassword(oldPassword: string, newPassword: string, confirmation: string) {
  const result = await operatorApiRequest<unknown>('/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ old_password: oldPassword, new_password: newPassword, confirm_new_password: confirmation }),
  });
  if (result === false || record(result)?.success === false || record(record(result)?.data)?.success === false) {
    throw new Error('Password change was rejected.');
  }
}
