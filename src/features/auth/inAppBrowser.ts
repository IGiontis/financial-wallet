// These apps open links in a browser of their own, where Google refuses to sign anyone in: the forms say so.
export const isInAppBrowser = typeof navigator !== "undefined" && /FBAN|FBAV|Instagram|WhatsApp|Messenger|LinkedIn/i.test(navigator.userAgent);
