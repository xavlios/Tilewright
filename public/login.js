import { api, $ } from './dom.js';
const { ready } = await api('GET', '/api/status');
const reset = ready && new URLSearchParams(location.search).has('reset');
const setting = !ready || reset;
if (setting) {
  $('#heading').textContent = reset ? 'Choose a new password' : 'Set up Tilewright';
  $('#intro').textContent = reset ? 'Run the reset command on the server to get a code.' : 'The setup code is in the server log. It was printed when Tilewright started.';
  $('#code-row').hidden = false; $('#code').required = true;
  $('#pw-label').textContent = 'New password, 10 characters or more';
  $('#password').minLength = 10; $('#go').textContent = 'Save password';
}
$('#password').autocomplete = setting ? 'new-password' : 'current-password';
$(setting ? '#code' : '#password').focus();
$('#form').addEventListener('submit', async e => {
  e.preventDefault(); $('#error').textContent = ''; $('#go').disabled = true;
  try {
    const password = $('#password').value;
    await (setting ? api('POST', '/api/password', { code: $('#code').value, password }) : api('POST', '/api/login', { password }));
    location.href = '/';
  } catch (err) { $('#error').textContent = err.message; $('#go').disabled = false; }
});
