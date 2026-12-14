interface Env {
  API_ORIGIN?: string;
}

interface Context {
  request: Request;
  env: Env;
}

// Forwards /api/* to the Go API as /*, the same way proxy.conf.json does in development.
export async function onRequest({ request, env }: Context): Promise<Response> {
  if (!env.API_ORIGIN) {
    return Response.json({ error: 'API_ORIGIN is not set' }, { status: 500 });
  }
  const url = new URL(request.url);
  const target = env.API_ORIGIN.replace(/\/$/, '') + url.pathname.replace(/^\/api/, '') + url.search;
  return fetch(new Request(target, request));
}
