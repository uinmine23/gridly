// Are we inside the Mac app (WKWebView with the "native" bridge) or a browser?
export const isMacApp = !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.native);

// Call the Swift side. Returns a Promise with Swift's reply.
export function native(cmd, args = {}) {
  return window.webkit.messageHandlers.native.postMessage({ cmd, ...args });
}

export function blobToBase64(blob) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result).split(',')[1] || '');
    fr.onerror = () => rej(fr.error);
    fr.readAsDataURL(blob);
  });
}
