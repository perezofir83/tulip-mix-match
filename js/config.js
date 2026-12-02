// Where the price engine runs. Locally: the dev server. On GitHub Pages: the Apps Script web app.
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
export const API_URL = LOCAL ? '/api' : 'https://script.google.com/macros/s/AKfycbzU1XIW8tHYehaHqky3Cpd4gMy4WQQna_lxIVvdbt3_CBR-S9RMa9sIIFJItIMTsEFG/exec';
