/** Nombre maximum de lignes renvoyées par Supabase en une réponse (« Max rows »). */
const MAX_ROWS = 1000;

/**
 * Supabase coupe sans prévenir toute lecture à MAX_ROWS lignes. Ce fetch va chercher
 * les pages suivantes et rend une réponse complète.
 *
 * Une requête qui fixe elle-même .range() ou .limit(1000) ou moins n'est pas modifiée.
 */
export const fetchAllPages: typeof fetch = async (input, init) => {
  const response = await fetch(input, init);

  const method = (init?.method ?? 'GET').toUpperCase();
  if (method !== 'GET' || !response.ok || typeof input === 'object' && 'method' in input) return response;

  const url = new URL(String(input));
  if (!url.pathname.includes('/rest/v1/') || url.pathname.includes('/rpc/')) return response;

  const limitParam = url.searchParams.get('limit');
  const wanted = limitParam ? Number(limitParam) : Infinity;
  if (url.searchParams.has('offset') || wanted <= MAX_ROWS) return response;

  const firstRows: unknown = await response.clone().json().catch(() => null);
  if (!Array.isArray(firstRows) || firstRows.length < MAX_ROWS) return response;

  const fetchPage = (offset: number, order: string | null) => {
    const pageUrl = new URL(url);
    pageUrl.searchParams.set('offset', String(offset));
    pageUrl.searchParams.set('limit', String(Math.min(MAX_ROWS, wanted - offset)));
    if (order) pageUrl.searchParams.set('order', order);
    return fetch(pageUrl.toString(), init);
  };

  // L'id départage les lignes à égalité : sans lui, des lignes peuvent être sautées ou doublées entre deux pages
  const requestedOrder = url.searchParams.get('order');
  const hasIdOrder = requestedOrder?.split(',').some(part => part.split('.')[0] === 'id');
  let order = hasIdOrder ? requestedOrder : [requestedOrder, 'id.asc'].filter(Boolean).join(',');
  let rows: unknown[] = firstRows;
  if (!hasIdOrder) {
    const sorted = await fetchPage(0, order);
    if (sorted.ok) rows = await sorted.json();
    else order = requestedOrder; // table sans colonne id
  }

  for (let last = rows.length; last >= MAX_ROWS && rows.length < wanted;) {
    const page = await fetchPage(rows.length, order);
    // Mieux vaut une erreur visible qu'un résultat incomplet
    if (!page.ok) return page;
    const pageRows: unknown[] = await page.json();
    rows = rows.concat(pageRows);
    last = pageRows.length;
  }

  const headers = new Headers({ 'content-type': 'application/json' });
  const total = response.headers.get('content-range')?.split('/')[1];
  if (total) headers.set('content-range', `0-${rows.length - 1}/${total}`);
  return new Response(JSON.stringify(rows), { status: 200, headers });
};
