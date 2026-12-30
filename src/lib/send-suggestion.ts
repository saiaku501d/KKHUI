// Sending a short suggestion (a new game, news of a game) from the browser: the Turnstile check, the request to the
// site's Worker, the answer for the visitor with a link to the suggestion on «Долучитися». The long form of an edit
// (components/SuggestForm.astro) does the same with its own extras.
import { checkSuggestion } from '../../worker/suggestions.js';

/** Sends; the form is reset after success. Returns the number of the suggestion, or null. */
export async function sendSuggestion(form: HTMLFormElement, input: Record<string, unknown>, status: HTMLElement): Promise<string | null> {
  const data = new FormData(form);
  status.dataset.tone = 'error';
  // The Worker's own rules first: the visitor sees what to fix at once.
  const checked = checkSuggestion(input);
  if (checked.error) { status.textContent = checked.error; return null; }
  const token = String(data.get('cf-turnstile-response') ?? '');
  if (!token) { status.textContent = 'Зачекайте, доки завершиться перевірка, що ви людина.'; return null; }
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (button) button.disabled = true;
  status.dataset.tone = '';
  status.textContent = 'Надсилання…';
  try {
    const response = await fetch('/api/suggestions', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...input, website: data.get('website'), turnstileToken: token }),
    });
    const answer = (response.headers.get('content-type') ?? '').includes('application/json') ? await response.json().catch(() => ({})) : {};
    if (!response.ok) throw new Error(answer.error || (response.status === 404
      ? 'Сервер пропозицій не відповідає за цією адресою (локальний перегляд?).' : `Не вдалося надіслати (код ${response.status}).`));
    form.reset();
    status.dataset.tone = 'ok';
    const link = Object.assign(document.createElement('a'), { href: `/edits/?ref=${encodeURIComponent(answer.id)}`, textContent: 'на сторінці «Долучитися»' });
    status.replaceChildren(`Каталог дякує за пропозицію! Її номер: ${answer.id}. Стан видно `, link, '.');
    return String(answer.id);
  } catch (error) {
    status.dataset.tone = 'error';
    status.textContent = error instanceof Error ? error.message : 'Не вдалося надіслати.';
    return null;
  } finally {
    if (button) button.disabled = false;
    // A Turnstile token is good once: the next suggestion needs a fresh check.
    (window as { turnstile?: { reset: () => void } }).turnstile?.reset();
  }
}
