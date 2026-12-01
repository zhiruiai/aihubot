import type { Page } from 'playwright-core';
import type { SyncToken } from '../../../../shared/types';

export async function workspaceEventStream(
  page: Page,
  workspaceId: string,
  userId: string,
  sync: SyncToken,
) {
  await page.addInitScript(
    ({ workspaceId, userId, sync }) => {
      const fetch = window.fetch.bind(window);
      window.fetch = async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input, location.href);
        if (
          url.origin !== location.origin ||
          url.pathname !== `/api/workspaces/${workspaceId}/events`
        )
          return fetch(input, init);
        const request = new Request(input, init);
        if (request.method !== 'GET' || request.headers.get('X-OpenBot-Expected-User') !== userId)
          return new Response(null, { status: 403 });
        request.signal.throwIfAborted();
        const encoder = new TextEncoder();
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode(`event: sync\ndata: ${JSON.stringify(sync)}\n\n`));
            window.addEventListener(
              'fixture-workspace-update',
              (event) => {
                sync.revision = (event as CustomEvent<number>).detail;
                controller.enqueue(
                  encoder.encode(`id: ${sync.epoch}:${sync.revision}\nevent: update\ndata: {}\n\n`),
                );
              },
              { signal: request.signal },
            );
            request.signal.addEventListener('abort', () => controller.close(), { once: true });
          },
        });
        return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
      };
    },
    { workspaceId, userId, sync },
  );
  return (revision: number) =>
    page.evaluate((detail) => {
      window.dispatchEvent(new CustomEvent('fixture-workspace-update', { detail }));
    }, revision);
}
