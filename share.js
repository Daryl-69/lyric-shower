// Fills in the link and QR code the app passed in the page's query string.
const q = new URLSearchParams(location.search);
document.getElementById('url').textContent = q.get('url');
document.getElementById('qr').src = q.get('qr');
I18N.apply(document, I18N.resolve(q.get('lang'), navigator.language)); // the app passes its interface language
document.title = I18N.t(document.documentElement.lang, 's_window');
