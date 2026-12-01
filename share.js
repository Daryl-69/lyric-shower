// Fills in the link and QR code the app passed in the page's query string.
const q = new URLSearchParams(location.search);
document.getElementById('url').textContent = q.get('url');
document.getElementById('qr').src = q.get('qr');
