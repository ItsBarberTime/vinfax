(async function () {
  const App = await window.App.ready;
  const form = document.getElementById('auth-form');
  const mode = form.dataset.mode; // "login" | "register"
  const err = document.getElementById('auth-error');
  const nextRaw = App.qs('next') || '/';
  const next = /^\/(?!\/)/.test(nextRaw) ? nextRaw : '/';
  // Admins land straight on the dashboard (unless a specific ?next was given).
  const dest = (user) => (!App.qs('next') && user && user.isAdmin ? '/admin' : next);
  function pwProblem(pw) {
    pw = String(pw || '');
    if (pw.length < 7) return 'Password must be at least 7 characters.';
    if (!/[A-Z]/.test(pw)) return 'Password needs an uppercase letter.';
    if (!/[a-z]/.test(pw)) return 'Password needs a lowercase letter.';
    if (!/[0-9]/.test(pw)) return 'Password needs a number.';
    if (!/[^A-Za-z0-9]/.test(pw)) return 'Password needs a symbol (like ! ? # $).';
    return null;
  }
  // live password-rule hint
  if (mode === 'register') {
    const pwIn = form.password;
    const rules = document.getElementById('pw-rules');
    if (pwIn && rules) pwIn.addEventListener('input', () => {
      const bad = pwProblem(pwIn.value);
      rules.textContent = bad || '✓ Strong password';
      rules.style.color = bad ? 'var(--muted)' : 'var(--green)';
    });
  }

  const say = (cls, html) => {
    err.className = cls;
    err.innerHTML = html;
  };

  document.querySelectorAll('[data-keep-next]').forEach((a) => {
    a.href = a.getAttribute('href') + '?next=' + encodeURIComponent(next);
  });

  if (App.me) {
    location.href = dest(App.me);
    return;
  }
  if (App.qs('verify') === 'bad') say('form-error', 'That confirmation link is invalid or was already used. Try signing in.');

  const offer = document.getElementById('intro-offer');
  if (offer && App.config.pricing.introCents > 0) {
    offer.textContent = `New accounts get their first report for ${App.money(App.config.pricing.introCents)}.`;
    offer.classList.remove('hidden');
  }

  // Cloudflare "verify you are human" box, when the site owner turned it on
  let turnstileToken = '';
  const tsBox = document.getElementById('turnstile');
  if (App.config.turnstileSiteKey && tsBox) {
    window.onTurnstileLoad = () =>
      window.turnstile.render(tsBox, {
        sitekey: App.config.turnstileSiteKey,
        callback: (t) => (turnstileToken = t),
        'expired-callback': () => (turnstileToken = ''),
      });
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?onload=onTurnstileLoad&render=explicit';
    s.async = true;
    document.head.appendChild(s);
  }

  async function resend(email) {
    await App.api('/auth/resend-verification', { email });
    App.toast('Confirmation email sent. Check your inbox and spam folder.');
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.className = 'hidden';
    const btn = e.submitter;
    const email = form.email.value.trim();
    const password = form.password.value;
    const extra = {};
    if (mode === 'register') {
      const name = form.name.value.trim();
      const phone = form.phone.value.trim();
      const email2 = form.email2.value.trim();
      if (!name) return say('form-error', 'Please enter your name.');
      if (!email.includes('@') || !email.includes('.')) return say('form-error', 'Your email must include @ and a dot.');
      if (email.toLowerCase() !== email2.toLowerCase()) return say('form-error', 'The two emails do not match.');
      if (phone.replace(/\D/g, '').length < 7) return say('form-error', 'Please enter a valid phone number.');
      const pw = pwProblem(password);
      if (pw) return say('form-error', pw);
      if (password !== form.confirm.value) return say('form-error', 'Passwords do not match.');
      Object.assign(extra, { name, phone, email2 });
    }
    if (App.config.turnstileSiteKey && !turnstileToken) return say('form-error', 'Please tick the "verify you are human" box.');
    App.busy(btn, true, mode === 'login' ? 'Signing in…' : 'Creating account…');
    try {
      const r = await App.api('/auth/' + mode, { email, password, turnstile: turnstileToken, ...extra });
      if (r.needsVerification) {
        App.busy(btn, false);
        form.querySelectorAll('.field, button[type=submit], #turnstile').forEach((el) => el.classList.add('hidden'));
        say('form-ok', `Almost done! We sent a confirmation link to <b>${App.esc(email)}</b>. Click it to finish creating your account.<br><br><a href="#" id="resend">Send the email again</a>`);
        document.getElementById('resend').onclick = (ev) => (ev.preventDefault(), resend(email));
        return;
      }
      location.href = dest(r.user);
    } catch (ex) {
      App.busy(btn, false);
      if (window.turnstile && tsBox && App.config.turnstileSiteKey) {
        window.turnstile.reset(tsBox);
        turnstileToken = '';
      }
      if (ex.data && ex.data.needsVerification) {
        say('form-error', `${App.esc(ex.message)} <a href="#" id="resend">Send it again</a>`);
        document.getElementById('resend').onclick = (ev) => (ev.preventDefault(), resend(email));
      } else say('form-error', App.esc(ex.message));
    }
  });
})();
