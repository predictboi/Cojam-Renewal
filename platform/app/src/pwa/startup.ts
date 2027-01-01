import type { Lang } from '../i18n/langs';
import { inlineText } from '../i18n/inline';

// This screen runs before App's normal update prompt can mount. Only an
// explicit retry can activate a waiting worker. Leave wallet storage alone.
function waitUntil(worker: ServiceWorker, until: ServiceWorkerState) {
  return new Promise<void>(resolve => {
    function check() {
      if (worker.state === until || worker.state === 'redundant' || worker.state === 'activated') {
        worker.removeEventListener('statechange',check);
        resolve();
      }
    }
    worker.addEventListener('statechange',check);
    check();
  });
}

export async function retryStartup() {
  let cancelled = false;
  let timeout: number | undefined;
  async function refresh() {
    const registration = await navigator.serviceWorker?.getRegistration();
    if (!registration || cancelled) return;
    if (!registration.waiting && !registration.installing) {
      await registration.update();
    }
    if (registration.installing) await waitUntil(registration.installing,'installed');
    const waiting = registration.waiting;
    if (!waiting || cancelled) return;
    waiting.postMessage({type:'SKIP_WAITING'});
    await waitUntil(waiting,'activated');
  }
  try {
    await Promise.race([refresh(), new Promise<void>(done => {timeout=window.setTimeout(done,6000)})]);
  } catch { /* A denied service worker or an offline update should not block retry. */ }
  finally {
    cancelled = true;
    window.clearTimeout(timeout);
    location.reload();
  }
}

// A slow import can still finish. Keep the app able to mount even after
// presenting the manual retry, without reloading a login callback in a loop.
export async function loadLogin<T>(root: HTMLElement, lang: Lang, load: () => Promise<T>) {
  const tr = inlineText(lang);
  const panel = document.createElement('section');
  panel.className = 'qa-connect boot-login';
  const mark = document.createElement('img');
  mark.src = '/assets/cojam-mark.svg';
  mark.alt = 'COJAM';
  mark.width = mark.height = 42;
  const message = document.createElement('p');
  message.setAttribute('role','status');
  message.textContent = tr('로그인 화면을 준비하고 있어요.', 'Preparing sign-in…', 'ログイン画面を準備しています。', 'Đang mở màn hình đăng nhập…');
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.hidden = true;
  retry.textContent = tr('다시 시도', 'Try again', '再試行', 'Thử lại');
  retry.onclick = () => {
    retry.disabled = true;
    retry.textContent = tr('업데이트 확인 중…', 'Checking for updates…', '更新を確認中…', 'Đang kiểm tra bản cập nhật…');
    void retryStartup();
  };
  panel.append(mark,message,retry);
  root.replaceChildren(panel);
  const slow = window.setTimeout(() => {
    message.textContent = tr('로그인 화면을 여는 데 시간이 걸리고 있어요.', 'Sign-in is taking longer than usual.', 'ログイン画面の表示に時間がかかっています。', 'Màn hình đăng nhập đang tải lâu hơn bình thường.');
    retry.hidden = false;
  }, 10000);
  try {
    return await load();
  } catch {
    message.textContent = tr('로그인 화면을 불러오지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.', 'Couldn’t load sign-in. Check your connection and try again.', 'ログイン画面を開けませんでした。通信環境を確認して、もう一度お試しください。', 'Không tải được màn hình đăng nhập. Hãy kiểm tra kết nối mạng rồi thử lại.');
    retry.hidden = false;
    return null;
  } finally { window.clearTimeout(slow); }
}
