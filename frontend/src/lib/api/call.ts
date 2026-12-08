/** Browser-side call to this site's own API: the JSON answer, or an Error carrying its Arabic message. */
export async function call<T>(url: string, method: 'GET' | 'POST' | 'PUT' | 'DELETE' = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(typeof data?.error === 'string' ? data.error : 'تعذر تنفيذ الطلب. حاول مرة أخرى.');
  return data as T;
}

export const messageOf = (failure: unknown) => (failure instanceof Error ? failure.message : 'تعذر تنفيذ الطلب. حاول مرة أخرى.');
