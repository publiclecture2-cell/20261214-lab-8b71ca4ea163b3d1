const form = document.querySelector('#login');
form.addEventListener('submit', async event => {
  event.preventDefault();
  const status = document.querySelector('#status');
  try {
    const response = await fetch('/admin/api/login', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({password: form.elements.password.value})
    });
    if (!response.ok) throw Error(response.status === 401 ? '비밀번호를 확인해 주세요.' : '로그인 요청을 처리하지 못했습니다.');
    location.replace('/admin');
  } catch (error) {
    status.textContent = error.message;
  }
});
