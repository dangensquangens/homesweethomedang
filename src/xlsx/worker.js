import { makeWorkbook } from './export.js';

self.addEventListener('message', async ({ data }) => {
  try {
    const args = data.payload ?? data;
    const bytes = await makeWorkbook({
      ...args,
      onProgress: (progress, message) => self.postMessage({ type: 'progress', progress, message }),
    });
    self.postMessage({ type: 'done', bytes }, [bytes.buffer]);
  } catch (error) {
    self.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
});
