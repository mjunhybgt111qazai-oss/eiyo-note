// iPhoneアプリ（ios/）の中で動いているときの橋渡し。Webで開いたときは使わない。
export const IN_APP = globalThis.location?.protocol === 'eiyo:';
/** iPhone側に頼む。name は copy / share / export / backup / restore（ios/EiyoNote/WebViewController.swift）。 */
export const native = (name, data = {}) => globalThis.webkit.messageHandlers.app.postMessage({ name, ...data });
