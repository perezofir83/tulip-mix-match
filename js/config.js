// Where the price engine runs. Locally, also from a phone on the same Wi-Fi: the dev server. On GitHub Pages: the Apps Script web app.
const LOCAL = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(location.hostname);
export const API_URL = LOCAL ? '/api' : 'https://script.google.com/macros/s/AKfycbwqPNoSOr1FTmxMfmq23A2g877uyFYpu4i0J-1BgwZCaJehNopcJoYtJknyh6OUePQq/exec';
