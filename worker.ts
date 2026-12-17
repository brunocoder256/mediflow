import worker from './.open-next/worker.js';

export default {
  fetch: worker.fetch,

  async scheduled(_controller, env, ctx) {
    const secret = env.CRON_SECRET ?? process.env.CRON_SECRET;
    const response = await worker.fetch(
      new Request('https://mediflowiq.online/api/push/dispatch', {
        method: 'POST',
        headers: secret ? { Authorization: `Bearer ${secret}` } : {},
      }),
      env,
      ctx,
    );
    if (!response.ok) {
      console.error(`Push dispatch failed with status ${response.status}`);
    }
  },
};
